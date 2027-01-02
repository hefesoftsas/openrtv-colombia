/* Open RTV Colombia TV — UI + Motor D-Pad + Previews de video en carrusel + Reproducción Nativa */
(function () {
  "use strict";

  const API = window.RTVC_API;
  const STORAGE = {
    list: "rtvc_mylist_v2",
    reactions: "rtvc_title_reactions_v1",
    pendingReactions: "rtvc_pending_reactions_v1",
    progress: "rtvc_progress_v2",
    kids: "rtvc_kids_mode_v2",
    muted: "rtvc_preview_muted_v3"
  };

  const CATALOG_REFRESH_MS = 15 * 60 * 1000; // 15 min
  const LIVE_REFRESH_MS = 3 * 60 * 1000;     // 3 min (EPG / programación en vivo)
  const RESUME_STALE_MS = 5 * 60 * 1000;     // 5 min al volver a la app

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatMs(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  const HERO_BATCH_SIZE = 3;
  const HERO_RECENT_MAX = 12;
  const HERO_RECENT_KEY = "rtvc_tv_hero_recent_v1";
  const HERO_RECENT_KIDS_KEY = "rtvc_tv_hero_recent_kids_v1";

  function shuffleHeroList(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function tvHeroCardId(card) {
    return String(card && (card.id || card.slug || card.title) || "").trim();
  }

  function readTvHeroRecent(kidsMode) {
    const raw = readJSON(kidsMode ? HERO_RECENT_KIDS_KEY : HERO_RECENT_KEY, []);
    return Array.isArray(raw) ? raw.map(String) : [];
  }

  function recordTvHeroRecent(cards, kidsMode) {
    const key = kidsMode ? HERO_RECENT_KIDS_KEY : HERO_RECENT_KEY;
    const prev = readTvHeroRecent(kidsMode);
    const nextIds = cards.map(tvHeroCardId).filter(Boolean);
    writeJSON(key, [...nextIds, ...prev.filter((id) => !nextIds.includes(id))].slice(0, HERO_RECENT_MAX));
  }

  function buildTvHeroPool(heroList, rowsList, kidsMode) {
    const rawHero = Array.isArray(heroList) ? heroList : [];
    const rawRows = Array.isArray(rowsList) ? rowsList : [];
    const all = [...rawHero, ...rawRows.flatMap((r) => (r && r.items) || [])];
    const seen = new Set();
    const strict = [];
    for (const c of all) {
      if (!c) continue;
      if (kidsMode && !c.isKids) continue;
      if (c.mediaType === "audio" || c.isLive) continue;
      if (!c.backdropUrl && !c.posterUrl) continue;
      const id = tvHeroCardId(c);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      strict.push(c);
    }
    const base = strict.length ? strict : rawHero.filter((c) => c && (!kidsMode || c.isKids));
    const recentSet = new Set(readTvHeroRecent(kidsMode));
    const fresh = shuffleHeroList(base.filter((c) => !recentSet.has(tvHeroCardId(c))));
    const old = shuffleHeroList(base.filter((c) => recentSet.has(tvHeroCardId(c))));
    return [...fresh, ...old];
  }

  function takeNextTvHeroBatch(batchSize = HERO_BATCH_SIZE) {
    const pool = state.heroPool || [];
    if (!pool.length) return [];
    if (pool.length <= batchSize) {
      recordTvHeroRecent(pool, state.kidsMode);
      return pool.slice();
    }
    const prevIds = new Set((state.heroItems || []).map(tvHeroCardId));
    if (state.heroPoolCursor >= pool.length) {
      const rest = shuffleHeroList(pool.filter((c) => !prevIds.has(tvHeroCardId(c))));
      const tail = shuffleHeroList(pool.filter((c) => prevIds.has(tvHeroCardId(c))));
      state.heroPool = [...rest, ...tail];
      state.heroPoolCursor = 0;
    }
    const slice = state.heroPool.slice(state.heroPoolCursor, state.heroPoolCursor + batchSize);
    state.heroPoolCursor += slice.length;
    if (slice.length < batchSize) {
      const picked = new Set(slice.map(tvHeroCardId));
      const filler = shuffleHeroList(pool.filter((c) => !picked.has(tvHeroCardId(c)) && !prevIds.has(tvHeroCardId(c))));
      for (const item of filler) {
        if (slice.length >= batchSize) break;
        slice.push(item);
      }
      state.heroPoolCursor = state.heroPool.length;
    }
    recordTvHeroRecent(slice, state.kidsMode);
    return slice;
  }

  const state = {
    tab: "inicio",
    heroItems: [],
    heroPool: [],
    heroPoolCursor: 0,
    lastHomeCatalogSig: "",
    heroIndex: 0,
    heroTimer: null,
    spotlightCard: null,
    previewMuted: readJSON(STORAGE.muted, false) === true,
    currentRows: [],
    currentGridItems: [],
    liveChannels: [],
    searchQuery: "",
    myList: readJSON(STORAGE.list, []),
    reactions: readJSON(STORAGE.reactions, {}),
    personView: null,
    progress: readJSON(STORAGE.progress, {}),
    kidsMode: Boolean(readJSON(STORAGE.kids, false)),
    detailData: null,
    detailRequest: null,
    detailSeasonIdx: 0,
    detailCardMap: new Map(),
    activePlayContext: null,
    cardIndex: new Map(),
    loadingToken: 0,
    searchToken: 0,
    searchTimer: null,
    searchLoading: false,
    lastRefreshByTab: {},
    refreshTimer: null,
    refreshing: false,
    focus: {
      zone: "hero", // rail | hero | rows | grid | search-kb | modal | exit
      railIdx: 1,
      heroIdx: 0,
      rowIdx: 0,
      rowColMemory: {},
      gridIdx: 0,
      kbRow: 2,
      kbCol: 0,
      exitIdx: 0,
      returnZone: "hero"
    }
  };

  /* ===================== Single-Instance Video Preview Engine ===================== */
  const previewEngine = {
    timer: null,
    startupTimer: null,
    token: 0,
    hls: null,
    activeVideo: null,
    activePill: null,
    activeHasAudio: false,
    lastCard: null,
    lastTarget: null, // "hero" | "modal"
    pausedByLifecycle: false,
    detailPreviewFinished: false,

    stop() {
      clearTimeout(this.timer);
      clearTimeout(this.startupTimer);
      this.timer = null;
      this.startupTimer = null;
      this.token++;
      if (this.hls) {
        try {
          this.hls.destroy();
        } catch (_) {}
        this.hls = null;
      }
      if (this.activeVideo) {
        try {
          this.activeVideo.muted = true;
          this.activeVideo.volume = 0;
          this.activeVideo.ontimeupdate = null;
          this.activeVideo.onended = null;
          this.activeVideo.onplaying = null;
          this.activeVideo.onloadedmetadata = null;
          this.activeVideo.onerror = null;
          this.activeVideo.pause();
          this.activeVideo.removeAttribute("src");
          this.activeVideo.load();
          this.activeVideo.classList.remove("playing");
        } catch (_) {}
      }
      if (this.activePill) {
        this.activePill.classList.remove("visible");
      }
      this.activeVideo = null;
      this.activePill = null;
      this.activeHasAudio = false;
    },

    _playWithFallback(videoEl, myToken, onFailure) {
      videoEl.muted = state.previewMuted;
      videoEl.volume = state.previewMuted ? 0 : 1;
      Promise.resolve(videoEl.play()).catch((error) => {
        if (myToken !== this.token || error.name === "AbortError") return;
        if (videoEl.muted) {
          onFailure();
          return;
        }
        videoEl.muted = true;
        videoEl.volume = 0;
        Promise.resolve(videoEl.play()).catch((retryError) => {
          if (myToken === this.token && retryError.name !== "AbortError") onFailure();
        });
      });
    },

    schedule(card, target, delayMs, onMeta) {
      if (target === "hero" && isAnyModalOpen()) return;
      if (target === "modal" && this.detailPreviewFinished) return;
      this.stop();
      if (!card || card.mediaType === "audio" || this.pausedByLifecycle) return;
      this.lastCard = card;
      this.lastTarget = target;
      const myToken = this.token;
      this.timer = setTimeout(() => this._start(card, target, myToken, onMeta), delayMs || 850);
    },

    async _start(card, target, myToken, onMeta) {
      if (myToken !== this.token || this.pausedByLifecycle) return;
      const videoEl =
        target === "modal"
          ? document.getElementById("modal-preview-video")
          : document.getElementById("hero-preview-video");
      const pillEl =
        target === "modal"
          ? document.getElementById("modal-preview-pill")
          : document.getElementById("hero-preview-pill");
      if (!videoEl) return;

      const playOnce = target === "modal";
      const src = await API.getPreviewSource(card, {
        preferAudio: !state.previewMuted,
        preferTrailer: playOnce
      });
      if (myToken !== this.token || this.pausedByLifecycle || !src || !src.url) return;

      if (typeof onMeta === "function") onMeta(src);

      this.activeVideo = videoEl;
      this.activePill = pillEl;
      this.activeHasAudio = Boolean(src.hasAudio);
      videoEl.muted = state.previewMuted;
      videoEl.volume = state.previewMuted ? 0 : 1;
      videoEl.playsInline = true;
      videoEl.classList.remove("playing");
      if (pillEl) pillEl.classList.remove("visible");

      const playbackStart = Number(src.startSeconds) || 0;
      const playbackLimit = Number(src.maxSeconds) || 25;
      const nativeHls = src.type === "hls" && Boolean(videoEl.canPlayType("application/vnd.apple.mpegurl"));
      let attemptedNative = false;
      let attemptedMp4 = false;
      let sourceActive = false;

      const finishPreview = () => {
        if (myToken !== this.token) return;
        this.detailPreviewFinished = true;
        this.stop();
      };
      videoEl.onended = playOnce ? finishPreview : null;

      const markPlaying = () => {
        if (myToken !== this.token) return;
        clearTimeout(this.startupTimer);
        videoEl.classList.add("playing");
        if (pillEl) pillEl.classList.add("visible");
      };
      videoEl.onplaying = markPlaying;

      const useAlternative = () => {
        if (myToken !== this.token) return;
        clearTimeout(this.startupTimer);
        if (this.hls) {
          const hls = this.hls;
          this.hls = null;
          sourceActive = false;
          hls.destroy();
        }
        if (!attemptedNative && nativeHls) {
          attemptedNative = true;
          playDirect(src.url, true);
        } else if (!attemptedMp4 && src.fallbackMp4Url && src.fallbackMp4Url !== src.url) {
          attemptedMp4 = true;
          this.activeHasAudio = false;
          playDirect(src.fallbackMp4Url, false);
        } else {
          this.stop();
        }
      };

      const watchStartup = () => {
        clearTimeout(this.startupTimer);
        if ((!attemptedNative && nativeHls) || (!attemptedMp4 && src.fallbackMp4Url)) {
          this.startupTimer = setTimeout(useAlternative, 9500);
        }
      };

      const seekStart = () => {
        if (playbackStart > 0) {
          try { videoEl.currentTime = playbackStart; } catch (_) {}
        }
      };

      const playDirect = (url, isHls) => {
        sourceActive = true;
        videoEl.preload = "auto";
        videoEl.loop = !playOnce && !isHls;
        videoEl.ontimeupdate = () => {
          if (myToken !== this.token) return;
          if (!videoEl.paused && videoEl.currentTime > 0.05 && !videoEl.classList.contains("playing")) {
            markPlaying();
          }
          if (isHls) handleExcerptLimit();
        };
        videoEl.onloadedmetadata = isHls ? seekStart : null;
        videoEl.src = url;
        watchStartup();
        this._playWithFallback(videoEl, myToken, useAlternative);
      };

      const handleExcerptLimit = () => {
        if (playOnce && src.isTrailer) return;
        if (myToken === this.token && videoEl.currentTime >= playbackStart + playbackLimit) {
          if (playOnce) finishPreview();
          else {
            try { videoEl.currentTime = playbackStart; } catch (_) {}
          }
        }
      };

      videoEl.onerror = () => {
        if (sourceActive && videoEl.error) useAlternative();
      };

      try {
        if (src.type === "mp4") {
          attemptedMp4 = true;
          playDirect(src.url, false);
        } else if (window.Hls && window.Hls.isSupported()) {
          videoEl.preload = "auto";
          const hls = new window.Hls({
            startLevel: 0,
            capLevelToPlayerSize: true,
            startPosition: playbackStart > 0 ? playbackStart : -1,
            maxBufferLength: 6,
            maxMaxBufferLength: 10,
            maxBufferSize: 12 * 1000 * 1000,
            backBufferLength: 2,
            enableWorker: false
          });
          this.hls = hls;
          videoEl.ontimeupdate = () => {
            if (myToken !== this.token) return;
            if (!videoEl.paused && videoEl.currentTime > 0.05 && !videoEl.classList.contains("playing")) {
              markPlaying();
            }
            handleExcerptLimit();
          };
          hls.on(window.Hls.Events.MEDIA_ATTACHED, () => {
            if (this.hls === hls && myToken === this.token) hls.loadSource(src.url);
          });
          hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
            if (this.hls !== hls || myToken !== this.token) return;
            this._playWithFallback(videoEl, myToken, useAlternative);
          });
          hls.on(window.Hls.Events.ERROR, (_, data) => {
            if (this.hls === hls && data && data.fatal) useAlternative();
          });
          sourceActive = true;
          watchStartup();
          hls.attachMedia(videoEl);
        } else {
          useAlternative();
        }
      } catch (_) {
        useAlternative();
      }
    },

    toggleMute() {
      state.previewMuted = !state.previewMuted;
      writeJSON(STORAGE.muted, state.previewMuted);
      const label = state.previewMuted ? "🔇 Silencio" : "🔊 Audio";
      const btn = document.getElementById("hero-mute");
      if (btn) btn.textContent = label;
      const modalBtn = document.getElementById("modal-mute-btn");
      if (modalBtn) modalBtn.textContent = label;
      showToast(state.previewMuted ? "Avances en silencio" : "Audio de avances activado");
      if (!state.previewMuted && this.lastCard && !this.activeHasAudio) {
        this.schedule(this.lastCard, this.lastTarget || "hero", 50);
      } else if (this.activeVideo) {
        this.activeVideo.muted = state.previewMuted;
        this.activeVideo.volume = state.previewMuted ? 0 : 1;
      }
    },

    pauseForLifecycle() {
      this.pausedByLifecycle = true;
      this.stop();
    },

    resumeAfterLifecycle() {
      this.pausedByLifecycle = false;
      if (isDetailPreviewVisible()) {
        this.schedule(state.detailData, "modal", 900);
      } else if (state.tab === "inicio" && state.spotlightCard && !isAnyModalOpen()) {
        this.schedule(state.spotlightCard, "hero", 900);
      }
    }
  };

  const appContent = document.getElementById("app-content");
  const tvRail = document.getElementById("tv-rail");
  const detailModal = document.getElementById("detail-modal");
  const tvOnboardingModal = document.getElementById("tv-onboarding-modal");
  const tvOnboardingContent = document.getElementById("tv-onboarding-content");
  const tvProvidersModal = document.getElementById("tv-providers-modal");
  const tvProvidersContent = document.getElementById("tv-providers-content");
  const tvAddonModal = document.getElementById("tv-addon-modal");
  const tvAddonContent = document.getElementById("tv-addon-content");
  const personContent = document.getElementById("person-content");
  const titleInfoContent = document.getElementById("title-info-content");
  let titleInfoView = null;
  const detailContent = document.getElementById("detail-content");
  const detailScroller = detailModal.querySelector(".modal-card");
  let detailPreviewVisible = false;
  const exitModal = document.getElementById("exit-modal");
  const loadingOverlay = document.getElementById("loading-overlay");
  const loadingLabel = document.getElementById("loading-label");
  const toastEl = document.getElementById("tv-toast");

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }

  function setBusy(on, label) {
    loadingLabel.textContent = label || "Cargando…";
    loadingOverlay.classList.toggle("open", Boolean(on));
  }

  function updateRailUI() {
    document.body.classList.toggle("kids-mode", state.kidsMode);
    document.getElementById("mylist-count").textContent = String(state.myList.length);
    document.getElementById("kids-label").textContent = state.kidsMode ? "Salir Niños" : "Modo Niños";
    document.querySelectorAll(".rail-btn[data-tab]").forEach((btn) => {
      const active = btn.dataset.tab === state.tab;
      btn.classList.toggle("active", active);
      if (active) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
  }

  function cardKey(card) {
    return card.id ? "id:" + card.id : "slug:" + card.slug;
  }

  function isInMyList(card) {
    if (!card) return false;
    const k = cardKey(card);
    return state.myList.some((c) => cardKey(c) === k);
  }

  function toggleMyList(card) {
    if (!card) return;
    const k = cardKey(card);
    const idx = state.myList.findIndex((c) => cardKey(c) === k);
    if (idx === -1) {
      state.myList.unshift({
        id: card.id || "",
        slug: card.slug || "",
        title: card.title || "",
        posterUrl: card.posterUrl || card.backdropUrl || "",
        backdropUrl: card.backdropUrl || card.posterUrl || "",
        previewVideoUrl: card.previewVideoUrl || "",
        brand: card.brand || "Open RTV",
        category: card.category || "",
        mediaType: card.mediaType || "video"
      });
      showToast(`Agregado a Mi Lista: ${card.title}`);
    } else {
      state.myList.splice(idx, 1);
      showToast(`Quitado de Mi Lista: ${card.title}`);
    }
    writeJSON(STORAGE.list, state.myList);
    updateRailUI();

    const heroListBtn = document.getElementById("hero-list");
    if (heroListBtn && state.spotlightCard && cardKey(state.spotlightCard) === k) {
      heroListBtn.textContent = isInMyList(state.spotlightCard) ? "✓ En Mi Lista" : "+ Mi Lista";
    }
    const modalListBtn = document.getElementById("modal-mylist-btn");
    if (modalListBtn && state.detailData && cardKey(state.detailData) === k) {
      modalListBtn.textContent = isInMyList(state.detailData) ? "✓ En Mi Lista" : "+ Mi Lista";
    }
    if (state.tab === "milista") {
      renderMyListView();
      applyFocus();
    }
  }

  function getProgress(id) {
    if (!id) return null;
    return state.progress[String(id)] || null;
  }

  /* ===================== Native ExoPlayer Dispatch ===================== */
  function callNativePlayer(payload) {
    previewEngine.stop();
    if (window.AndroidTV && typeof window.AndroidTV.playMedia === "function") {
      window.AndroidTV.playMedia(JSON.stringify(payload));
    } else {
      showToast(`Reproduciendo (nativo en Android TV): ${payload.title}`);
    }
  }

  async function playFromCard(card) {
    if (!card) return;
    previewEngine.stop();
    setBusy(true, `Preparando "${card.title}"…`);
    try {
      const detail = await API.getProductionDetail(card.id || card.slug, card);
      await playFromDetail(detail, null, null);
    } catch (e) {
      setBusy(false);
      showToast("No se pudo obtener el video. Intenta de nuevo.");
    }
  }

  function playTrailer(detail) {
    if (!detail || !detail.trailerAssetId) return;
    previewEngine.stop();
    callNativePlayer({
      itemId: "trailer:" + detail.id,
      title: `Tráiler — ${detail.title}`,
      subtitle: detail.brand || "Open RTV",
      artworkUrl: detail.backdropUrl || detail.posterUrl || "",
      mediaType: "video",
      isLive: false,
      assetId: detail.trailerAssetId,
      year: (detail._enriched && detail._enriched.year) || (detail.techSheet && detail.techSheet.year) || "",
      baseUrlHls: detail.baseUrlHls || API.getBaseUrlHls(),
      resumePositionMs: 0
    });
  }

  async function resolvePlayerMetadata(detail) {
    if (!detail || detail.mediaType === "audio") {
      return { imdbRating: "", year: "", awards: "", synopsis: "", cast: [] };
    }

    const buildFallbackPeople = (extObj) => {
      const ts = detail.techSheet || {};
      const dirs = (extObj && extObj.directors && extObj.directors.length) ? extObj.directors : (ts.directors || []);
      const actors = (extObj && extObj.castNames && extObj.castNames.length) ? extObj.castNames : (ts.cast || []);
      const seen = new Set();
      const list = [];
      const push = (n, role) => {
        const clean = String(n || "").trim();
        const k = clean.toLowerCase();
        if (!clean || seen.has(k)) return;
        seen.add(k);
        list.push({ name: clean, role, photoUrl: "", bio: "", fullBio: "", knownFor: "" });
      };
      dirs.slice(0, 2).forEach((n) => push(n, "Dirección"));
      actors.slice(0, 8).forEach((n) => push(n, "Elenco"));
      return list;
    };

    const enr = detail._enriched || {};
    const people = (Array.isArray(enr.castPeople) && enr.castPeople.length)
      ? enr.castPeople
      : buildFallbackPeople(enr);
    const baseSyn = detail.synopsis || "";
    const resolvedSyn = (baseSyn.length < 40 && enr.wikiSummary) ? enr.wikiSummary : baseSyn;

    return {
      imdbRating: enr.imdbRating || "",
      year: enr.year || (detail.techSheet && detail.techSheet.year) || "",
      awards: enr.awards || "",
      synopsis: resolvedSyn,
      cast: people.map((p) => ({
        name: p.name || "",
        role: p.role || "Elenco",
        photoUrl: p.photoUrl || "",
        bio: p.bio || "",
        fullBio: p.fullBio || "",
        knownFor: p.knownFor || "",
        source: p.source || ""
      }))
    };
  }

  async function playFromDetail(detail, startIdx, seasonIdx) {
    if (!detail) return;
    previewEngine.stop();
    setBusy(true, `Iniciando "${detail.title}"…`);
    try {
      const saved = getProgress(detail.id);
      const baseUrlHls = detail.baseUrlHls || API.getBaseUrlHls();
      const metaFields = await resolvePlayerMetadata(detail);
      const videoMetadata = Object.assign({
        trailerAssetId: detail.trailerAssetId || "",
        rankedPlayback: !state.kidsMode,
        commentsEnabled: canShowTitleComments(detail)
      }, metaFields);

      // Case 1: Unitary Movie / Documentary
      if (detail.mediaType === "video" && detail.videoAssetId) {
        state.activePlayContext = { card: detail };
        const resumeMs =
          saved && !saved.completed && saved.positionMs > 5000 ? saved.positionMs : 0;
        setBusy(false);
        callNativePlayer(Object.assign({
          itemId: String(detail.id),
          title: detail.title,
          subtitle: detail.brand || detail.category || "",
          artworkUrl: detail.backdropUrl || detail.posterUrl || "",
          mediaType: "video",
          isLive: false,
          assetId: detail.videoAssetId,
          baseUrlHls,
          resumePositionMs: resumeMs
        }, videoMetadata));
        return;
      }

      // Series playback keeps the full catalog of episodes available from the player.
      if (detail.seasons && detail.seasons.length > 0) {
        const selectedSeasonIndex = seasonIdx ?? (state.detailData === detail ? state.detailSeasonIdx : 0);
        const selectedSeason = detail.seasons[selectedSeasonIndex] || detail.seasons[0];
        const playlist = detail.seasons.flatMap((season, index) => season.episodes.map((ep) => ({
          episodeId: String(ep.episodeId),
          title: detail.title,
          episodeTitle: ep.title,
          episodeNumber: String(ep.num),
          episodeSynopsis: ep.synopsis,
          seasonId: String(index),
          seasonTitle: season.title,
          subtitle: [season.title, ep.label && ep.label !== ep.title ? ep.label : "", ep.title].filter(Boolean).join(" · "),
          artworkUrl: ep.artworkUrl || detail.backdropUrl || "",
          videoNodeId: String(ep.videoNodeId || ep.episodeId),
          duration: ep.duration || ""
        })));
        if (!playlist.length) throw new Error("Sin capítulos disponibles");
        const selected = selectedSeason.episodes[startIdx ?? 0];
        const preferredId = startIdx == null && saved && saved.episodeId
          ? String(saved.episodeId)
          : selected && String(selected.episodeId);
        const preferredIndex = playlist.findIndex((ep) => ep.episodeId === preferredId);
        const selectedIndex = selected ? playlist.findIndex((ep) => ep.episodeId === String(selected.episodeId)) : 0;
        const idx = preferredIndex >= 0 ? preferredIndex : Math.max(0, selectedIndex);
        const resumeMs = startIdx == null && saved && !saved.completed
          && playlist[idx].episodeId === String(saved.episodeId) && saved.positionMs > 5000
          ? saved.positionMs : 0;
        state.activePlayContext = { card: detail };
        setBusy(false);
        callNativePlayer(Object.assign({
          itemId: String(detail.id),
          title: detail.title,
          subtitle: playlist[idx].subtitle,
          artworkUrl: detail.backdropUrl || detail.posterUrl || "",
          mediaType: "video",
          isLive: false,
          baseUrlHls,
          resumePositionMs: resumeMs,
          playlist,
          playlistIndex: idx
        }, videoMetadata));
        return;
      }

      // Case 3: Podcast / Radionovela (direct MP3 playlist)
      if (detail.audios && detail.audios.length > 0) {
        let idx = typeof startIdx === "number" ? startIdx : 0;
        let resumeMs = 0;
        if (startIdx == null && saved && saved.episodeId) {
          const found = detail.audios.findIndex(
            (a) => String(a.episodeId) === String(saved.episodeId)
          );
          if (found !== -1) {
            idx = found;
            if (!saved.completed && saved.positionMs > 5000) resumeMs = saved.positionMs;
          }
        }
        state.activePlayContext = { card: detail };
        const playlist = detail.audios.map((a) => ({
          episodeId: String(a.episodeId),
          title: detail.title,
          subtitle: a.title,
          artworkUrl: a.artworkUrl || detail.posterUrl || "",
          streamUrl: a.streamUrl,
          duration: a.duration || ""
        }));
        setBusy(false);
        callNativePlayer({
          itemId: String(detail.id),
          title: detail.title,
          subtitle: playlist[idx].subtitle,
          artworkUrl: playlist[idx].artworkUrl,
          mediaType: "audio",
          isLive: false,
          resumePositionMs: resumeMs,
          playlist,
          playlistIndex: idx
        });
        return;
      }

      throw new Error("No se encontró flujo reproducible");
    } catch (e) {
      setBusy(false);
      showToast("Este contenido no tiene reproducción disponible ahora.");
    }
  }

  function playLiveChannel(ch) {
    if (!ch || !ch.streamUrl) return;
    state.activePlayContext = null;
    callNativePlayer({
      itemId: "live:" + ch.id,
      title: ch.name,
      subtitle: ch.currentShow || ch.tagline || "En vivo",
      artworkUrl: ch.coverUrl || "",
      mediaType: ch.mediaType === "audio" ? "audio" : "video",
      isLive: true,
      streamUrl: ch.streamUrl
    });
  }

  function onPlaybackResult(res) {
    if (!res || res.isLive || !res.itemId || String(res.itemId).startsWith("trailer:")) return;
    const ctxCard = (state.activePlayContext && state.activePlayContext.card) || null;
    const pos = Math.max(0, Number(res.positionMs) || 0);
    const dur = Math.max(0, Number(res.durationMs) || 0);
    if (pos < 3000 && !res.completed && !res.restartedFromBeginning) return;

    const pct = dur > 0 ? Math.min(99, Math.max(4, Math.round((pos / dur) * 100))) : 15;
    const existing = state.progress[String(res.itemId)] || {};
    state.progress[String(res.itemId)] = {
      item: ctxCard
        ? {
            id: String(ctxCard.id),
            slug: ctxCard.slug || "",
            title: ctxCard.title || "",
            posterUrl: ctxCard.posterUrl || ctxCard.backdropUrl || "",
            backdropUrl: ctxCard.backdropUrl || ctxCard.posterUrl || "",
            previewVideoUrl: ctxCard.previewVideoUrl || "",
            brand: ctxCard.brand || "Open RTV",
            category: ctxCard.category || "",
            mediaType: ctxCard.mediaType || "video"
          }
        : existing.item || null,
      positionMs: res.completed ? 0 : pos,
      durationMs: dur,
      percent: res.completed ? 100 : pct,
      completed: Boolean(res.completed),
      episodeId: res.episodeId || "",
      episodeTitle: res.episodeTitle || "",
      updatedAt: Date.now()
    };
    if (pos < 3000 && !res.completed) delete state.progress[String(res.itemId)];
    writeJSON(STORAGE.progress, state.progress);

    if (state.tab === "inicio" && !detailModal.classList.contains("open")) {
      renderHomeDOM();
      bindDynamicEvents();
      applyFocus();
    } else if (detailModal.classList.contains("open") && state.detailData) {
      updateDetailPlayButton();
    }
  }

  /* ===================== HTML Builders ===================== */
  function buildImgWithFallback(src, title, brand, altClass, eager) {
    const safeSrc = API.safeMediaUrl(src);
    if (!safeSrc) {
      return `<div class="poster-fallback">
        <div class="poster-fallback-brand">${esc(brand || "Open RTV")}</div>
        <div class="poster-fallback-title">${esc(title)}</div>
      </div>`;
    }
    const loadAttr = eager ? "eager" : "lazy";
    return `<img class="${altClass || ""}" src="${esc(safeSrc)}" alt="${esc(title)}" loading="${loadAttr}" decoding="async" onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='flex';" />
      <div class="poster-fallback" style="display:none">
        <div class="poster-fallback-brand">${esc(brand || "Open RTV")}</div>
        <div class="poster-fallback-title">${esc(title)}</div>
      </div>`;
  }

  function buildPosterCardHTML(card, zone, rowKey, colIdx, isWide, eager, rank) {
    const k = cardKey(card);
    state.cardIndex.set(k, card);
    const prog = card.id ? getProgress(card.id) : null;
    const badge =
      card.mediaType === "audio"
        ? `<span class="card-badge audio">AUDIO</span>`
        : card.label && card.label.length <= 16
          ? `<span class="card-badge">${esc(card.label)}</span>`
          : "";
    const progressBar =
      prog && prog.percent > 0 && !prog.completed
        ? `<div class="card-progress-wrap"><div class="card-progress-bar" style="width:${prog.percent}%"></div></div>`
        : "";
    const imgSrc = isWide ? card.backdropUrl || card.posterUrl : card.posterUrl || card.backdropUrl;

    return `<button type="button" class="poster-card ${isWide ? "wide" : ""}" data-focusable="true" data-zone="${zone}" data-row="${esc(rowKey)}" data-col="${colIdx}" data-card-key="${esc(k)}"${rank ? ` aria-label="Puesto ${rank} · ${esc(card.title)}"` : ""}>
      ${buildImgWithFallback(imgSrc, card.title, card.brand, "", eager)}
      ${rank ? `<span class="ranking-position" aria-hidden="true">${rank}</span>` : ""}
      ${badge}
      <div class="card-caption">
        <div class="card-title">${esc(card.title)}</div>
        ${prog && prog.episodeTitle ? `<div class="card-subtitle">${esc(prog.episodeTitle)}</div>` : card.brand ? `<div class="card-subtitle">${esc(card.brand)}</div>` : ""}
      </div>
      ${progressBar}
    </button>`;
  }

  function renderLoadingSkeleton() {
    appContent.innerHTML = `<div class="skeleton-hero"></div>
      <div class="skeleton-row">
        ${Array(6).fill('<div class="skeleton-card"></div>').join("")}
      </div>`;
  }

  function renderErrorState(msg, retryFn) {
    appContent.innerHTML = `<section class="page-view">
      <div class="empty-state">
        <h3>Sin conexión con la fuente</h3>
        <p>${esc(msg || "No se pudo cargar el catálogo. Verifica la red del televisor.")}</p>
        <button type="button" id="retry-load-btn" class="btn btn-crimson" data-focusable="true" data-zone="grid">Reintentar</button>
      </div>
    </section>`;
    const btn = document.getElementById("retry-load-btn");
    if (btn) btn.addEventListener("click", retryFn);
    state.focus.zone = "grid";
    state.focus.gridIdx = 0;
    applyFocus();
  }

  /* ===================== Views ===================== */
  async function loadAndRenderCurrentTab() {
    clearInterval(state.heroTimer);
    previewEngine.stop();
    updateRailUI();
    const token = ++state.loadingToken;

    if (state.tab === "milista") {
      renderMyListView();
      applyFocus();
      return;
    }

    if (state.tab === "buscar") {
      renderSearchView(true);
      applyFocus();
      return;
    }

    renderLoadingSkeleton();

    try {
      if (state.tab === "inicio") {
        if (state.kidsMode) {
          const kids = await API.getKidsHome(false);
          if (token !== state.loadingToken) return;
          state.currentRows = kids.rows || [];
          state.heroPool = buildTvHeroPool(kids.hero || [], state.currentRows, true);
          state.lastHomeCatalogSig = JSON.stringify({
            k: true,
            h: (kids.hero || []).map(tvHeroCardId),
            r: state.currentRows.map((r) => [r.title, (r.items || []).map(tvHeroCardId)])
          });
        } else {
          const home = await API.getHome();
          if (token !== state.loadingToken) return;
          state.currentRows = home.rows;
          state.heroPool = buildTvHeroPool(home.hero || [], state.currentRows, false);
          state.lastHomeCatalogSig = JSON.stringify({
            k: false,
            h: (home.hero || []).map(tvHeroCardId),
            r: state.currentRows.map((r) => [r.title, (r.items || []).map(tvHeroCardId)])
          });
        }
        state.heroPoolCursor = 0;
        state.heroItems = takeNextTvHeroBatch(HERO_BATCH_SIZE);
        state.heroIndex = 0;
        state.lastRefreshByTab[state.tab] = Date.now();
        renderHomeDOM();
        bindDynamicEvents();
        if (state.focus.zone !== "rail") {
          state.focus.zone = "hero";
          state.focus.heroIdx = 0;
        }
        applyFocus();
      } else if (state.tab === "envivo") {
        const channels = await API.getLiveChannels();
        if (token !== state.loadingToken) return;
        state.liveChannels = state.kidsMode ? (channels || []).filter((ch) => ch && ch.isKids) : channels;
        state.lastRefreshByTab[state.tab] = Date.now();
        renderLiveDOM();
        bindDynamicEvents();
        if (state.focus.zone !== "rail") {
          state.focus.zone = "grid";
          state.focus.gridIdx = 0;
        }
        applyFocus();
      } else {
        const cat = await API.getCategory(state.tab);
        if (token !== state.loadingToken) return;
        state.currentGridItems = cat.items;
        state.lastRefreshByTab[state.tab] = Date.now();
        renderCategoryDOM(cat.title, cat.subtitle, cat.items);
        bindDynamicEvents();
        if (state.focus.zone !== "rail") {
          state.focus.zone = "grid";
          state.focus.gridIdx = 0;
        }
        applyFocus();
      }
      scheduleAutoRefresh();
    } catch (e) {
      if (token !== state.loadingToken) return;
      renderErrorState("No pudimos obtener datos de la fuente configurada.", () =>
        loadAndRenderCurrentTab()
      );
    }
  }

  /* ===================== Automatic & Manual Content Refresh ===================== */
  function computeCurrentSignature(tab) {
    if (tab === "inicio") {
      return state.lastHomeCatalogSig || JSON.stringify({
        k: Boolean(state.kidsMode),
        h: state.heroItems.map(tvHeroCardId),
        r: state.currentRows.map((r) => [r.title, (r.items || []).map(tvHeroCardId)])
      });
    }
    if (tab === "envivo") {
      return JSON.stringify(
        state.liveChannels.map((c) => [c.id, c.currentShow, c.schedule, c.streamUrl])
      );
    }
    return JSON.stringify(state.currentGridItems.map((i) => i.id || i.slug));
  }

  function scheduleAutoRefresh() {
    clearInterval(state.refreshTimer);
    if (state.tab === "buscar" || state.tab === "milista") return;
    const interval = state.tab === "envivo" ? LIVE_REFRESH_MS : CATALOG_REFRESH_MS;
    state.refreshTimer = setInterval(() => {
      refreshCurrentTab({ silent: true });
    }, interval);
  }

  async function refreshCurrentTab(opts) {
    const silent = Boolean(opts && opts.silent);
    const tab = state.tab;
    if (state.refreshing) return;
    if (silent && (previewEngine.pausedByLifecycle || isAnyModalOpen())) return;
    if (tab === "buscar" || tab === "milista") return;

    state.refreshing = true;
    if (!silent) {
      showToast("Actualizando catálogo…");
    }

    const prevSig = computeCurrentSignature(tab);
    const savedFocus = Object.assign({}, state.focus, {
      rowColMemory: Object.assign({}, state.focus.rowColMemory)
    });
    const savedScrollY = window.scrollY;

    try {
      if (!silent) API.clearCache();
      await API.getConfig(true);

      if (tab === "inicio") {
        let nextHero = [];
        let nextRows = [];
        if (state.kidsMode) {
          const kids = await API.getKidsHome(true);
          nextHero = kids.hero || [];
          nextRows = kids.rows || [];
        } else {
          const home = await API.getHome(true);
          nextHero = home.hero;
          nextRows = home.rows;
        }
        if (state.tab !== tab) return;
        state.lastRefreshByTab[tab] = Date.now();
        const nextSig = JSON.stringify({
          k: Boolean(state.kidsMode),
          h: nextHero.map(tvHeroCardId),
          r: nextRows.map((r) => [r.title, (r.items || []).map(tvHeroCardId)])
        });
        state.heroPool = buildTvHeroPool(nextHero, nextRows, state.kidsMode);
        if (!silent || nextSig !== prevSig) {
          state.lastHomeCatalogSig = nextSig;
          state.currentRows = nextRows;
          if (!silent || !state.heroItems.length) {
            state.heroPoolCursor = 0;
            state.heroItems = takeNextTvHeroBatch(HERO_BATCH_SIZE);
            state.heroIndex = 0;
          }
          renderHomeDOM();
          bindDynamicEvents();
          state.focus = savedFocus;
          if (!silent && state.focus.zone === "rail") {
            state.focus.zone = "hero";
            state.focus.heroIdx = 0;
          }
          window.scrollTo({ top: savedScrollY, behavior: "instant" });
          applyFocus();
          showToast("Catálogo actualizado");
        }
      } else if (tab === "envivo") {
        const rawChannels = await API.getLiveChannels(true);
        const channels = state.kidsMode ? (rawChannels || []).filter((ch) => ch && ch.isKids) : rawChannels;
        if (state.tab !== tab) return;
        state.lastRefreshByTab[tab] = Date.now();
        const nextSig = JSON.stringify(
          channels.map((c) => [c.id, c.currentShow, c.schedule, c.streamUrl])
        );
        if (!silent || nextSig !== prevSig) {
          state.liveChannels = channels;
          renderLiveDOM();
          bindDynamicEvents();
          state.focus = savedFocus;
          if (!silent && state.focus.zone === "rail") {
            state.focus.zone = "grid";
            state.focus.gridIdx = 0;
          }
          applyFocus();
          showToast("Programación En Vivo actualizada");
        }
      } else {
        const cat = await API.getCategory(tab, true);
        if (state.tab !== tab) return;
        state.lastRefreshByTab[tab] = Date.now();
        const nextSig = JSON.stringify(cat.items.map((i) => i.id || i.slug));
        if (!silent || nextSig !== prevSig) {
          state.currentGridItems = cat.items;
          renderCategoryDOM(cat.title, cat.subtitle, cat.items);
          bindDynamicEvents();
          state.focus = savedFocus;
          if (!silent && state.focus.zone === "rail") {
            state.focus.zone = "grid";
            state.focus.gridIdx = 0;
          }
          window.scrollTo({ top: savedScrollY, behavior: "instant" });
          applyFocus();
          showToast("Catálogo actualizado");
        }
      }
    } catch (_) {
      if (!silent) {
        showToast("Sin conexión para actualizar");
      }
    } finally {
      state.refreshing = false;
    }
  }

  function onAppResume() {
    previewEngine.resumeAfterLifecycle();
    const last = state.lastRefreshByTab[state.tab] || 0;
    const staleLimit = state.tab === "envivo" ? LIVE_REFRESH_MS : RESUME_STALE_MS;
    if (Date.now() - last >= staleLimit) {
      refreshCurrentTab({ silent: true });
    }
  }

  window.addEventListener("online", () => {
    if (document.getElementById("retry-load-btn")) {
      loadAndRenderCurrentTab();
    } else {
      refreshCurrentTab({ silent: true });
    }
  });

  function renderHomeDOM() {
    clearInterval(state.heroTimer);
    if (!state.heroItems.length) {
      appContent.innerHTML = `<section class="page-view"><div class="empty-state"><h3>Catálogo vacío</h3></div></section>`;
      return;
    }
    if (state.heroIndex >= state.heroItems.length) state.heroIndex = 0;
    const activeHero = state.heroItems[state.heroIndex];
    state.spotlightCard = activeHero;

    const prog = activeHero.id ? getProgress(activeHero.id) : null;
    const playLabel =
      prog && !prog.completed && prog.positionMs > 5000
        ? `Continuar ${formatMs(prog.positionMs)}`
        : "Reproducir";

    const heroDots = state.heroItems
      .map((_, idx) => `<span class="hero-dot ${idx === state.heroIndex ? "active" : ""}" data-hero-dot="${idx}"></span>`)
      .join("");

    const heroHTML = `<section class="hero" id="hero-billboard">
      <div class="hero-backdrop">
        <img id="hero-bg-img" src="${esc(API.safeMediaUrl(activeHero.backdropUrl || activeHero.posterUrl))}" alt="${esc(activeHero.title)}" style="width:100%;height:100%;object-fit:cover;object-position:center 22%;display:block;" />
        <video id="hero-preview-video" class="preview-video" playsinline preload="none"></video>
      </div>
      <div class="hero-scrim-left"></div>
      <div class="hero-scrim-bottom"></div>
      <div class="hero-content">
        <div class="hero-kicker" id="hero-kicker">
          <span class="kicker-accent" id="hero-brand">${esc(activeHero.brand || "Open RTV")}</span>
          <span id="hero-cat">${activeHero.category ? `· ${esc(activeHero.category)}` : ""}</span>
          <span id="hero-preview-pill" class="preview-pill"><span class="preview-pill-dot"></span>AVANCE</span>
        </div>
        <h1 class="hero-title" id="hero-title">${esc(activeHero.title)}</h1>
        <div class="hero-meta" id="hero-meta">
          <span class="imdb-badge" id="hero-imdb" style="display:none"><span class="imdb-tag">IMDb</span><span id="hero-imdb-val"></span></span>
          ${activeHero.rating ? `<span class="rating-box" id="hero-rating">${esc(activeHero.rating)}</span>` : `<span class="rating-box" id="hero-rating" style="display:none"></span>`}
          <span id="hero-year" style="display:none"></span>
          <span id="hero-type-label">${activeHero.mediaType === "audio" ? "Audio · Pódcast" : "Video HD · En la app"}</span>
        </div>
        <p class="hero-synopsis" id="hero-synopsis">${esc(activeHero.synopsis)}</p>
        <div class="hero-actions" id="hero-actions">
          <button type="button" id="hero-play" class="btn btn-primary" data-focusable="true" data-zone="hero">
            <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
            <span id="hero-play-label">${esc(playLabel)}</span>
          </button>
          <button type="button" id="hero-info" class="btn btn-secondary" data-focusable="true" data-zone="hero">
            Más información
          </button>
          <button type="button" id="hero-list" class="btn btn-ghost" data-focusable="true" data-zone="hero">
            ${isInMyList(activeHero) ? "✓ En Mi Lista" : "+ Mi Lista"}
          </button>
          <button type="button" id="hero-mute" class="btn btn-ghost btn-sm" data-focusable="true" data-zone="hero">
            ${state.previewMuted ? "🔇 Silencio" : "🔊 Audio"}
          </button>
        </div>
      </div>
      <div class="hero-dots" id="hero-dots">${heroDots}</div>
    </section>`;

    const rowSections = [];

    const continueEntries = Object.values(state.progress)
      .filter((p) => p && p.item && !p.completed && p.percent > 0)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 12);

    if (continueEntries.length > 0) {
      rowSections.push(`<section class="row-section">
        <div class="row-header">
          <h2 class="row-title">Seguir viendo</h2>
          <span class="row-count">${continueEntries.length}</span>
        </div>
        <div class="row-track" data-track="continue">
          ${continueEntries.map((p, idx) => buildPosterCardHTML(p.item, "rows", "continue", idx, false, true)).join("")}
        </div>
      </section>`);
    }
    if (!state.kidsMode) rowSections.push('<div id="home-rankings"></div>');

    for (let rIdx = 0; rIdx < state.currentRows.length; rIdx++) {
      const row = state.currentRows[rIdx];
      if (!row.items.length) continue;
      rowSections.push(`<section class="row-section">
        <div class="row-header">
          <h2 class="row-title">${esc(row.title)}</h2>
          <span class="row-count">${row.items.length}</span>
        </div>
        <div class="row-track" data-track="${esc(row.id)}">
          ${row.items.map((item, idx) => buildPosterCardHTML(item, "rows", row.id, idx, row.isWide, rIdx === 0 && idx < 6)).join("")}
        </div>
      </section>`);
    }

    appContent.innerHTML = `${heroHTML}<div class="rows-container">${rowSections.join("")}</div>`;
    currentFocusedEl = null;
    cachedRowTracks = Array.from(appContent.querySelectorAll(".row-track"));
    heroDom = {
      bgImg: document.getElementById("hero-bg-img"),
      brandEl: document.getElementById("hero-brand"),
      catEl: document.getElementById("hero-cat"),
      titleEl: document.getElementById("hero-title"),
      ratingEl: document.getElementById("hero-rating"),
      typeEl: document.getElementById("hero-type-label"),
      synEl: document.getElementById("hero-synopsis"),
      playLbl: document.getElementById("hero-play-label"),
      listBtn: document.getElementById("hero-list"),
      actionsEl: document.getElementById("hero-actions"),
      heroImdb: document.getElementById("hero-imdb"),
      heroImdbVal: document.getElementById("hero-imdb-val"),
      heroYear: document.getElementById("hero-year"),
      dots: Array.from(appContent.querySelectorAll(".hero-dot"))
    };
    const rankingContainer = document.getElementById("home-rankings");
    if (rankingContainer) renderRankings(rankingContainer);

    // Start short preview for the initial hero slide + IMDb enrichment
    previewEngine.schedule(activeHero, "hero", 900);
    enrichHeroBadge(activeHero, 0);

    // Gentle auto-rotation in batches of 3 while idle on hero zone & no modal is open
    state.heroTimer = setInterval(() => {
      if (state.tab !== "inicio" || isAnyModalOpen() || state.focus.zone !== "hero") return;
      if (state.heroIndex + 1 < state.heroItems.length) {
        state.heroIndex++;
      } else if (state.heroPool.length > state.heroItems.length) {
        state.heroItems = takeNextTvHeroBatch(HERO_BATCH_SIZE);
        state.heroIndex = 0;
      } else {
        state.heroIndex = 0;
      }
      if (state.heroItems[state.heroIndex]) {
        spotlightCard(state.heroItems[state.heroIndex], 600);
      }
    }, 18000);
  }

  const rankingRows = [
    ["week", "Top 10 de esta semana"],
    ["month", "Top 10 de este mes"]
  ];
  let renderedRankingData = null;

  function rankingMarkup(results, message) {
    return rankingRows.map(([period, title]) => {
      const cards = results?.[period] || [];
      const trackId = `ranking-${period}`;
      return `<section class="row-section ranking-row">
        <div class="row-header"><h2 class="row-title">${title}</h2></div>
        ${cards.length ? `<div class="row-track" data-track="${trackId}">${cards.map(({ card, rank }, index) =>
          buildPosterCardHTML(card, "rows", trackId, index, false, index < 4, rank)
        ).join("")}</div>` : `<p class="ranking-empty">${message}</p>`}
      </section>`;
    }).join("");
  }

  async function renderRankings(container) {
    container.innerHTML = renderedRankingData ? rankingMarkup(renderedRankingData.results, renderedRankingData.message)
      : rankingMarkup(null, "Consultando reproducciones…");
    cachedRowTracks = null;
    const response = await API.getRankings();
    if (!container.isConnected || state.tab !== "inicio" || state.kidsMode) return;
    if (renderedRankingData && renderedRankingData.response === response) return;
    const results = {};
    const known = new Map([...state.heroItems, ...state.currentRows.flatMap((row) => row.items)]
      .filter((card) => card.id).map((card) => [String(card.id), card]));
    const queue = [...new Set(rankingRows.flatMap(([key]) =>
      (response?.[key]?.items || []).slice(0, 10).map((item) => String(item.id))
        .filter((id) => /^[1-9]\d{0,8}$/.test(id) && !known.has(id))
    ))];
    const resolveNext = async () => {
      while (queue.length && container.isConnected) {
        const id = queue.shift();
        const card = await API.getProductionDetail(id).catch(() => null);
        if (card && card.title && card.mediaType === "video") known.set(id, card);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, resolveNext));
    if (!container.isConnected || state.tab !== "inicio" || state.kidsMode) return;

    for (const [period] of rankingRows) {
      results[period] = (response?.[period]?.items || []).slice(0, 10).map((item, index) =>
        ({ card: known.get(String(item.id)), rank: index + 1 })
      ).filter(({ card }) => card && card.mediaType === "video");
    }
    const message = response ? "Todavía no hay reproducciones para este período." : "Ranking no disponible por ahora.";
    renderedRankingData = { response, results, message };
    const oldTrack = getRowTracks()[state.focus.rowIdx];
    const oldCardKey = oldTrack?.children[state.focus.rowColMemory[oldTrack.dataset.track] || 0]?.dataset.cardKey;
    container.innerHTML = rankingMarkup(results, message);
    cachedRowTracks = null;
    const tracks = getRowTracks();
    const nextIndex = tracks.findIndex((track) => track.dataset.track === oldTrack?.dataset.track);
    if (nextIndex >= 0) {
      state.focus.rowIdx = nextIndex;
      const col = Array.from(tracks[nextIndex].children).findIndex((card) => card.dataset.cardKey === oldCardKey);
      if (col >= 0) state.focus.rowColMemory[tracks[nextIndex].dataset.track] = col;
    }
    if (state.focus.zone === "rows") applyFocus();
  }

  let heroDom = null;
  let heroEnrichTimer = null;
  let heroEnrichToken = 0;
  let currentFocusedEl = null;
  let modalFocusColumn = null;
  let cachedRailBtns = null;
  let cachedRowTracks = null;

  function spotlightCard(card, previewDelayMs) {
    if (!card || state.tab !== "inicio") return;
    state.spotlightCard = card;

    const hd = heroDom || {};
    const bgImg = hd.bgImg;
    if (bgImg) {
      const nextSrc = API.safeMediaUrl(card.backdropUrl || card.posterUrl);
      if (nextSrc && bgImg.src !== nextSrc) bgImg.src = nextSrc;
      bgImg.alt = card.title || "";
    }

    const brandEl = hd.brandEl;
    const catEl = hd.catEl;
    const titleEl = hd.titleEl;
    const ratingEl = hd.ratingEl;
    const typeEl = hd.typeEl;
    const synEl = hd.synEl;
    const playLbl = hd.playLbl;
    const listBtn = hd.listBtn;
    const actionsEl = hd.actionsEl;

    if (brandEl) brandEl.textContent = card.brand || "Open RTV";
    if (catEl) catEl.textContent = card.category ? `· ${card.category}` : "";
    if (titleEl) titleEl.textContent = card.title || "";
    if (ratingEl) {
      if (card.rating) {
        ratingEl.textContent = card.rating;
        ratingEl.style.display = "inline-block";
      } else {
        ratingEl.style.display = "none";
      }
    }
    if (typeEl) {
      typeEl.textContent = card.mediaType === "audio" ? "Audio · Pódcast" : "Video HD · En la app";
    }
    if (synEl) synEl.textContent = card.synopsis || "";
    const prog = card.id ? getProgress(card.id) : null;
    if (playLbl) {
      playLbl.textContent =
        prog && !prog.completed && prog.positionMs > 5000
          ? `Continuar ${formatMs(prog.positionMs)}`
          : "Reproducir";
    }
    if (listBtn) {
      listBtn.textContent = isInMyList(card) ? "✓ En Mi Lista" : "+ Mi Lista";
    }
    if (actionsEl) {
      actionsEl.classList.toggle("dimmed", state.focus.zone === "rows");
    }

    if (hd.dots) {
      for (let i = 0; i < hd.dots.length; i++) {
        hd.dots[i].classList.toggle("active", Number(hd.dots[i].dataset.heroDot) === state.heroIndex);
      }
    }

    if (hd.heroImdb) hd.heroImdb.style.display = "none";
    if (hd.heroYear) hd.heroYear.style.display = "none";

    previewEngine.schedule(card, "hero", previewDelayMs || 850, (meta) => {
      if (state.spotlightCard !== card) return;
      if (meta.backdropUrl && bgImg && bgImg.src !== meta.backdropUrl) {
        bgImg.src = meta.backdropUrl;
      }
      if (meta.synopsis && synEl && !synEl.textContent) {
        synEl.textContent = meta.synopsis;
      }
      if (meta.rating && ratingEl && ratingEl.style.display === "none") {
        ratingEl.textContent = meta.rating;
        ratingEl.style.display = "inline-block";
      }
    });
    enrichHeroBadge(card, 350);
  }

  function enrichHeroBadge(card, delayMs) {
    clearTimeout(heroEnrichTimer);
    if (!card || card.mediaType === "audio") return;
    const myTok = ++heroEnrichToken;
    heroEnrichTimer = setTimeout(async () => {
      if (myTok !== heroEnrichToken || state.spotlightCard !== card) return;
      const ext = await API.getExternalMetadata(card);
      if (!ext || myTok !== heroEnrichToken || state.spotlightCard !== card) return;
      const hd = heroDom || {};
      if (hd.heroImdb && hd.heroImdbVal && ext.imdbRating) {
        hd.heroImdbVal.textContent = ext.imdbRating;
        hd.heroImdb.style.display = "inline-flex";
      }
      if (hd.heroYear && ext.year) {
        hd.heroYear.textContent = ext.year;
        hd.heroYear.style.display = "inline";
      }
    }, typeof delayMs === "number" ? delayMs : 350);
  }

  function renderCategoryDOM(title, subtitle, items) {
    appContent.innerHTML = `<section class="page-view">
      <div class="view-header">
        <div>
          <h1 class="view-title">${esc(title)}</h1>
          <p class="view-subtitle">${esc(subtitle)}</p>
        </div>
        <span class="row-count">${items.length} títulos</span>
      </div>
      ${
        items.length === 0
          ? `<div class="empty-state"><h3>No hay títulos disponibles</h3></div>`
          : `<div id="catalog-grid" class="catalog-grid">
              ${items.map((it, idx) => buildPosterCardHTML(it, "grid", "grid", idx, false)).join("")}
            </div>`
      }
    </section>`;
  }

  function renderMyListView() {
    appContent.innerHTML = `<section class="page-view">
      <div class="view-header">
        <div>
          <h1 class="view-title">Mi Lista</h1>
          <p class="view-subtitle">Tus títulos guardados para ver después en el TV.</p>
        </div>
        <span class="row-count">${state.myList.length} títulos</span>
      </div>
      ${
        state.myList.length === 0
          ? `<div class="empty-state">
              <h3>Tu lista está vacía</h3>
              <p>Entra a cualquier título y selecciona "+ Mi Lista" para guardarlo aquí.</p>
              <button type="button" id="empty-home-btn" class="btn btn-crimson" data-focusable="true" data-zone="grid">Explorar Inicio</button>
            </div>`
          : `<div id="catalog-grid" class="catalog-grid">
              ${state.myList.map((it, idx) => buildPosterCardHTML(it, "grid", "grid", idx, false)).join("")}
            </div>`
      }
    </section>`;
    bindDynamicEvents();
  }

  function renderLiveDOM() {
    appContent.innerHTML = `<section class="page-view">
      <div class="view-header">
        <div>
          <h1 class="view-title">Señales En Vivo</h1>
          <p class="view-subtitle">Televisión y radio pública en directo, reproducidas dentro de la app.</p>
        </div>
        <span class="row-count">${state.liveChannels.length} señales</span>
      </div>
      <div id="live-grid" class="live-grid">
        ${state.liveChannels
          .map((ch, idx) => {
            const chColor =
              ch.id === "senal-colombia"
                ? "#FF0033"
                : ch.id === "canal-institucional"
                  ? "#FFCC33"
                  : ch.id === "radionica"
                    ? "#FF0099"
                    : "#FF9900";
            return `<button type="button" class="live-card" style="--ch-color:${chColor}" data-focusable="true" data-zone="grid" data-live-idx="${idx}">
              ${ch.coverUrl ? `<img class="live-card-bg" src="${esc(ch.coverUrl)}" alt="${esc(ch.name)}" loading="lazy" />` : ""}
              <div class="live-card-scrim"></div>
              <div class="live-card-body">
                <div>
                  <div class="live-chip-row">
                    <span class="live-indicator"><span class="live-dot"></span>EN VIVO</span>
                    <span class="rating-box">${esc(ch.type)}</span>
                  </div>
                  <h2 class="live-name">${esc(ch.name)}</h2>
                  <p class="live-tagline">${esc(ch.tagline)}</p>
                </div>
                <div class="live-show-box">
                  <div class="live-show-label">${esc(ch.schedule)}</div>
                  <div class="live-show-name">${esc(ch.currentShow)}</div>
                </div>
              </div>
            </button>`;
          })
          .join("")}
      </div>
    </section>`;
  }

  /* ===================== Netflix TV D-Pad Search ===================== */
  const KB_ROWS = [
    [
      { label: "Espacio", act: "space", span: 3 },
      { label: "⌫ Borrar", act: "back", span: 2 },
      { label: "Limpiar", act: "clear", span: 2 }
    ],
    [
      { label: "🎤 Voz", act: "voice", span: 3 },
      { label: "⌨ Teclado TV", act: "native", span: 4 }
    ],
    ["A", "B", "C", "D", "E", "F", "G"].map((c) => ({ label: c, ch: c })),
    ["H", "I", "J", "K", "L", "M", "N"].map((c) => ({ label: c, ch: c })),
    ["Ñ", "O", "P", "Q", "R", "S", "T"].map((c) => ({ label: c, ch: c })),
    ["U", "V", "W", "X", "Y", "Z", "-"].map((c) => ({ label: c, ch: c })),
    ["1", "2", "3", "4", "5", "6", "7"].map((c) => ({ label: c, ch: c })),
    [
      { label: "8", ch: "8" },
      { label: "9", ch: "9" },
      { label: "0", ch: "0" },
      { label: "🔍 Buscar", act: "submit", span: 4, primary: true }
    ]
  ];

  const SEARCH_SUGGESTIONS = [
    "Caracol",
    "Serpiente",
    "Kalimán",
    "Frailejón",
    "Pena máxima",
    "Ciro Guerra"
  ];

  function renderSearchView(initial) {
    const kbHtml = KB_ROWS.map((row, rIdx) =>
      row
        .map((k, cIdx) => {
          const spanCls = k.span ? ` span-${k.span}` : "";
          const priCls = k.primary ? " kb-primary" : "";
          const dataAttr = k.ch
            ? `data-kb-ch="${esc(k.ch)}"`
            : `data-kb-act="${esc(k.act)}"`;
          return `<button type="button" class="kb-key${spanCls}${priCls}" data-kb-r="${rIdx}" data-kb-c="${cIdx}" ${dataAttr} data-focusable="true">${esc(k.label)}</button>`;
        })
        .join("")
    ).join("");

    appContent.innerHTML = `<section class="search-view" aria-labelledby="search-section-title">
      <div class="search-layout">
        <div class="search-kb-panel">
          <h1 id="search-section-title" class="search-section-title">Buscar</h1>
          <div class="search-query-display" id="search-query-display">
            <span id="search-query-text"></span><span class="search-caret"></span>
          </div>
          <div class="kb-grid" id="search-kb-grid">${kbHtml}</div>
        </div>
        <div class="search-results-panel">
          <div class="search-results-header">
            <h2 class="search-results-title" id="search-results-heading">Búsquedas populares</h2>
            <span class="search-status" id="search-status">Sugerencias</span>
          </div>
          <div id="search-results-area"></div>
        </div>
      </div>
    </section>`;

    updateSearchQueryDisplay();
    renderSearchResultsArea();

    const kbGrid = document.getElementById("search-kb-grid");
    if (kbGrid) {
      kbGrid.querySelectorAll(".kb-key").forEach((btn) => {
        btn.addEventListener("click", () => {
          const ch = btn.dataset.kbCh;
          const act = btn.dataset.kbAct;
          if (ch) {
            state.searchQuery += ch.toLowerCase();
            updateSearchQueryDisplay();
            scheduleLiveSearch(false);
          } else if (act === "space") {
            if (state.searchQuery && !state.searchQuery.endsWith(" ")) {
              state.searchQuery += " ";
              updateSearchQueryDisplay();
            }
          } else if (act === "back") {
            if (state.searchQuery.length > 0) {
              state.searchQuery = state.searchQuery.slice(0, -1);
              updateSearchQueryDisplay();
              scheduleLiveSearch(false);
            }
          } else if (act === "clear") {
            state.searchQuery = "";
            state.currentGridItems = [];
            clearTimeout(state.searchTimer);
            state.searchToken++;
            state.searchLoading = false;
            updateSearchQueryDisplay();
            renderSearchResultsArea();
          } else if (act === "voice") {
            if (window.AndroidTV && typeof window.AndroidTV.startVoiceSearch === "function") {
              window.AndroidTV.startVoiceSearch();
            } else {
              showToast("Búsqueda por voz disponible en Android TV");
            }
          } else if (act === "native") {
            if (window.AndroidTV && typeof window.AndroidTV.openNativeKeyboard === "function") {
              window.AndroidTV.openNativeKeyboard(state.searchQuery || "");
            }
          } else if (act === "submit") {
            scheduleLiveSearch(true);
          }
        });
      });
    }

    if (initial && state.focus.zone !== "rail") {
      state.focus.zone = "search-kb";
      state.focus.kbRow = 2;
      state.focus.kbCol = 0;
    }
  }

  function updateSearchQueryDisplay() {
    const el = document.getElementById("search-query-text");
    if (!el) return;
    if (state.searchQuery) {
      el.className = "";
      el.textContent = state.searchQuery;
    } else {
      el.className = "search-query-placeholder";
      el.textContent = "Escribe o dicta un título…";
    }
  }

  function getLocalSearchMatches(q) {
    const norm = (s) =>
      String(s || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
    const needle = norm(q);
    if (needle.length < 2) return [];
    const seen = new Set();
    const hits = [];
    for (const card of state.cardIndex.values()) {
      if (!card || !card.title) continue;
      const k = cardKey(card);
      if (seen.has(k)) continue;
      if (norm(card.title).includes(needle) || norm(card.brand || "").includes(needle)) {
        seen.add(k);
        hits.push(card);
      }
      if (hits.length >= 12) break;
    }
    return hits;
  }

  function renderSearchResultsArea() {
    const area = document.getElementById("search-results-area");
    const status = document.getElementById("search-status");
    const heading = document.getElementById("search-results-heading");
    if (!area) return;

    const q = state.searchQuery.trim();
    if (!q) {
      if (heading) heading.textContent = "Búsquedas populares";
      if (status) status.textContent = "Toca una sugerencia";
      const popularPool = Array.from(state.cardIndex.values()).slice(0, 6);
      area.innerHTML = `<div class="suggest-chips">
          ${SEARCH_SUGGESTIONS.map(
            (s) =>
              `<button type="button" class="suggest-chip" data-suggest="${esc(s)}" data-focusable="true">${esc(s)}</button>`
          ).join("")}
        </div>
        ${
          popularPool.length > 0
            ? `<div id="catalog-grid" class="search-grid">${popularPool
                .map((it, idx) => buildPosterCardHTML(it, "grid", "search", idx, false, true))
                .join("")}</div>`
            : ""
        }`;
    } else if (state.currentGridItems.length > 0) {
      if (heading) heading.textContent = `Resultados para "${q}"`;
      if (status) {
        status.textContent = state.searchLoading
          ? `${state.currentGridItems.length} · Actualizando…`
          : `${state.currentGridItems.length} resultado${state.currentGridItems.length === 1 ? "" : "s"}`;
      }
      area.innerHTML = `<div id="catalog-grid" class="search-grid">
          ${state.currentGridItems
            .map((it, idx) => buildPosterCardHTML(it, "grid", "search", idx, false, idx < 6))
            .join("")}
        </div>`;
    } else if (state.searchLoading) {
      if (heading) heading.textContent = `Buscando "${q}"…`;
      if (status) status.textContent = "Consultando catálogo…";
      area.innerHTML = `<div class="empty-state"><h3>Buscando "${esc(q)}"…</h3><p>Un momento mientras consultamos la fuente configurada.</p></div>`;
    } else {
      if (heading) heading.textContent = `Sin resultados`;
      if (status) status.textContent = "0 resultados";
      area.innerHTML = `<div class="empty-state">
          <h3>Sin resultados para "${esc(q)}"</h3>
          <p>Prueba otra palabra o usa una sugerencia rápida:</p>
        </div>
        <div class="suggest-chips" style="margin-top:14px">
          ${SEARCH_SUGGESTIONS.map(
            (s) =>
              `<button type="button" class="suggest-chip" data-suggest="${esc(s)}" data-focusable="true">${esc(s)}</button>`
          ).join("")}
        </div>`;
    }

    // Bind ONLY suggest chips (card clicks are handled via delegated listener on appContent)
    area.querySelectorAll("[data-suggest]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.searchQuery = btn.dataset.suggest;
        updateSearchQueryDisplay();
        scheduleLiveSearch(true);
      });
    });
  }

  function cleanVoiceQuery(raw) {
    let q = String(raw || "").trim();
    q = q.replace(/[.,!?¿¡;:]+$/g, "").replace(/\s+/g, " ").trim();
    // Strip common Spanish voice-command lead-ins
    q = q.replace(/^(?:quiero\s+ver|mu[eé]strame|buscar|busca|encuentra|poner|pon|reproducir|reproduce|ver)\s+/i, "");
    q = q.replace(/^(?:la\s+pel[ií]cula|la\s+serie|el\s+documental|el\s+programa|el\s+p[oó]dcast|el\s+podcast|la\s+novela)\s+(?:de\s+|del\s+)?/i, "");
    return q.replace(/[.,!?¿¡;:]+$/g, "").replace(/\s+/g, " ").trim();
  }

  function stripStopwords(q) {
    const stops = new Set(["el", "la", "los", "las", "de", "del", "un", "una", "unos", "unas", "en", "y", "a", "al", "pelicula", "serie", "documental"]);
    const words = String(q || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !stops.has(w));
    return words.join(" ").trim();
  }

  function scheduleLiveSearch(immediate) {
    clearTimeout(state.searchTimer);
    const q = state.searchQuery.trim();
    if (!q) {
      state.currentGridItems = [];
      state.searchLoading = false;
      renderSearchResultsArea();
      return;
    }

    // Show instant local cache matches right away while API responds
    const localHits = getLocalSearchMatches(q);
    if (localHits.length > 0 && state.currentGridItems.length === 0) {
      state.currentGridItems = localHits;
    }
    state.searchLoading = true;
    renderSearchResultsArea();

    const delay = immediate ? 0 : 600;
    const myToken = ++state.searchToken;
    state.searchTimer = setTimeout(async () => {
      try {
        let remote = await API.search(q);
        if (myToken !== state.searchToken) return;
        if (remote.length === 0 && q.includes(" ")) {
          const reduced = stripStopwords(q);
          if (reduced && reduced !== q.toLowerCase()) {
            remote = await API.search(reduced);
            if (myToken !== state.searchToken) return;
          }
        }
        state.searchLoading = false;
        state.currentGridItems = remote.length > 0 ? remote : localHits;
        renderSearchResultsArea();
        if (immediate && state.currentGridItems.length > 0 && state.tab === "buscar") {
          state.focus.zone = "grid";
          state.focus.gridIdx = 0;
          applyFocus();
        }
      } catch (_) {
        if (myToken !== state.searchToken) return;
        state.searchLoading = false;
        state.currentGridItems = localHits;
        renderSearchResultsArea();
      }
    }, delay);
  }

  function setSearchQueryFromNative(q) {
    const clean = cleanVoiceQuery(q);
    if (!clean) {
      showToast("No se entendió la búsqueda. Intenta de nuevo.");
      return;
    }
    if (detailModal.classList.contains("open")) closeDetail();
    if (state.detailRequest) {
      state.detailRequest = null;
      setBusy(false);
    }
    if (exitModal.classList.contains("open")) {
      exitModal.classList.remove("open");
    }
    previewEngine.stop();
    state.searchQuery = clean;
    state.currentGridItems = [];
    if (state.tab !== "buscar") {
      state.tab = "buscar";
      updateRailUI();
      renderSearchView(false);
    } else {
      updateSearchQueryDisplay();
    }
    showToast(`Buscando "${clean}"…`);
    state.focus.zone = "search-kb";
    applyFocus();
    scheduleLiveSearch(true);
  }

  function runSearch() {
    scheduleLiveSearch(true);
  }

  /* ===================== Detail Modal ===================== */
  function isDetailPreviewVisible() {
    const hero = detailContent.querySelector(".modal-hero");
    return Boolean(state.detailData && !state.personView && !titleInfoView && detailModal.classList.contains("open")
      && hero && detailScroller.scrollTop < hero.offsetHeight * 0.55);
  }

  function updateDetailPreviewVisibility() {
    const visible = isDetailPreviewVisible();
    if (detailPreviewVisible === visible) return;
    detailPreviewVisible = visible;
    if (visible) previewEngine.schedule(state.detailData, "modal", 550);
    else previewEngine.stop();
  }

  detailScroller.addEventListener("scroll", updateDetailPreviewVisibility, { passive: true });

  async function openDetail(card) {
    if (!card) return;
    previewEngine.stop();
    if (!isAnyModalOpen()) {
      state.focus.returnZone = state.focus.zone;
    }
    const request = {};
    state.detailRequest = request;
    setBusy(true, `Cargando "${card.title}"…`);
    try {
      const detail = await API.getProductionDetail(card.id || card.slug, card);
      if (state.detailRequest !== request) return;
      setBusy(false);
      state.detailData = detail;
      previewEngine.detailPreviewFinished = false;
      state.personView = null;
      state.detailSeasonIdx = 0;
      renderDetailModal();
      detailScroller.scrollTop = 0;
      detailModal.classList.add("open");
      state.focus.zone = "modal";
      setFocusEl(getModalFocusables()[0]);
      detailPreviewVisible = isDetailPreviewVisible();
      if (detailPreviewVisible) previewEngine.schedule(detail, "modal", 700);
    } catch (_) {
      if (state.detailRequest !== request) return;
      setBusy(false);
      showToast("No se pudo cargar el detalle de este título.");
    } finally {
      if (state.detailRequest === request) state.detailRequest = null;
    }
  }

  function updateDetailPlayButton() {
    const btn = document.getElementById("modal-play-btn");
    const d = state.detailData;
    if (!btn || !d) return;
    const saved = getProgress(d.id);
    if (saved && !saved.completed && saved.positionMs > 5000) {
      btn.textContent = `▶ Continuar ${formatMs(saved.positionMs)}`;
    } else {
      btn.textContent = d.mediaType === "audio" ? "▶ Escuchar ahora" : "▶ Reproducir ahora";
    }
  }

  function episodeButtons(episodes) {
    return episodes.map((ep, idx) =>
      `<button type="button" class="episode-item video-episode" data-ep-idx="${idx}" data-focusable="true">
        ${ep.artworkUrl ? `<img class="episode-thumb" src="${esc(ep.artworkUrl)}" alt="" loading="lazy" />` : '<span class="episode-thumb"></span>'}
        <span class="episode-info">
          <span class="ep-title">${esc(ep.num)}. ${esc(ep.title)}</span>
          ${ep.duration ? `<span class="ep-duration">${esc(ep.duration)}</span>` : ""}
        </span>
      </button>`
    ).join("");
  }

  function reactionButton(value, label) {
    const direction = value === "dislike" ? ' transform="translate(0 24) scale(1 -1)"' : "";
    return `<button type="button" class="btn reaction-btn" data-reaction="${value}" data-focusable="true" aria-pressed="false">
      <svg class="reaction-thumb" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true" focusable="false">
        <g${direction}>
          <rect x="2.75" y="10" width="4" height="10" rx="1.2"/>
          <path d="M6.75 11.5 11 4a1.8 1.8 0 0 1 3.4.8v4.4h4.8a2 2 0 0 1 2 2.35l-1.2 6.4A2.5 2.5 0 0 1 17.5 20h-5.3a6 6 0 0 1-2.3-.45l-3.15-1.3"/>
        </g>
      </svg>
      <span class="reaction-label">${label}</span>
      <span class="reaction-count" hidden></span>
      <svg class="reaction-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <path d="m3 8 3 3 7-7"/>
      </svg>
    </button>`;
  }

  function renderDetailModal() {
    const d = state.detailData;
    if (!d) return;
    state.detailCardMap.clear();
    const saved = getProgress(d.id);
    const playText =
      saved && !saved.completed && saved.positionMs > 5000
        ? `▶ Continuar ${formatMs(saved.positionMs)}`
        : d.mediaType === "audio"
          ? "▶ Escuchar ahora"
          : "▶ Reproducir ahora";

    let listSectionHTML = "";
    if (d.seasons && d.seasons.length > 0) {
      const season = d.seasons[state.detailSeasonIdx] || d.seasons[0];
      const pills =
        d.seasons.length > 1
          ? `<div class="season-pills">
              ${d.seasons
                .map(
                  (s, idx) =>
                    `<button type="button" class="pill ${idx === state.detailSeasonIdx ? "active" : ""}" data-season-idx="${idx}" data-focusable="true" aria-pressed="${idx === state.detailSeasonIdx}">${esc(s.title)}</button>`
                )
                .join("")}
            </div>`
          : "";
      listSectionHTML = `<h3 id="modal-episode-count" class="section-subhead">Capítulos (${season.episodes.length})</h3>
        ${pills}
        <div class="episode-list video-episode-grid">${episodeButtons(season.episodes)}</div>`;
    } else if (d.audios && d.audios.length > 0) {
      const shown = d.audios.slice(0, 40);
      listSectionHTML = `<h3 id="modal-episode-count" class="section-subhead">Episodios de audio (${d.audios.length})</h3>
        <div class="episode-list">
          ${shown
            .map(
              (a, idx) => `<button type="button" class="episode-item" data-audio-idx="${idx}" data-focusable="true">
                <img class="episode-thumb square" src="${esc(a.artworkUrl)}" alt="${esc(a.title)}" loading="lazy" />
                <div class="episode-info">
                  <div class="ep-title">${esc(a.title)}</div>
                  <div class="ep-summary">${esc(a.summary)}</div>
                </div>
                <div class="ep-duration">${esc(a.duration || "")}</div>
              </button>`
            )
            .join("")}
        </div>`;
    }

    const similarHTML =
      d.related && d.related.length > 0
        ? `<h3 class="section-subhead">Títulos similares</h3>
           <div class="similar-grid">
             ${d.related
               .slice(0, 4)
               .map((s) => {
                 const k = cardKey(s);
                 state.detailCardMap.set(k, s);
                 return `<button type="button" class="similar-card" data-similar-key="${esc(k)}" data-focusable="true">
                   ${buildImgWithFallback(s.posterUrl || s.backdropUrl, s.title, s.brand)}
                   <div class="card-caption"><div class="card-title">${esc(s.title)}</div></div>
                 </button>`;
               })
               .join("")}
           </div>`
        : "";

    const trailerBtnHTML = d.trailerAssetId
      ? `<button type="button" id="modal-trailer-btn" class="btn btn-secondary" data-focusable="true">Ver tráiler</button>`
      : "";

    const backdrop = d.backdropUrl || d.posterUrl;
    const audioButton = d.mediaType === "audio" ? "" : `<button type="button" id="modal-mute-btn" class="btn btn-ghost btn-sm" data-focusable="true">${state.previewMuted ? "🔇 Silencio" : "🔊 Audio"}</button>`;
    const sectionLabel = d.mediaType === "audio" ? "Episodios" : "Capítulos";
    detailContent.innerHTML = `<div class="modal-hero">
        ${backdrop ? `<img class="modal-hero-bg${d.backdropUrl ? "" : " poster-backdrop"}" src="${esc(backdrop)}" alt="" />` : ""}
        <video id="modal-preview-video" class="modal-preview-video" playsinline preload="none"></video>
        <div class="modal-hero-scrim"></div>
        <div class="modal-hero-content">
          <span id="modal-preview-pill" class="preview-pill"><span class="preview-pill-dot"></span>AVANCE</span>
          <h2 id="modal-title-heading" class="modal-title">${esc(d.title)}</h2>
          <div class="meta-strip" id="modal-meta-strip">
            <span class="imdb-badge" id="modal-imdb-badge" style="display:none"><span class="imdb-tag">IMDb</span><span id="modal-imdb-val"></span></span>
            <span class="meta-gold">${esc(d.brand || "Open RTV")}</span>
            ${d.category ? `<span>·</span><span>${esc(d.category)}</span>` : ""}
            ${d.rating ? `<span class="rating-box">${esc(d.rating)}</span>` : ""}
            ${d.duration ? `<span>·</span><span>${esc(d.duration)}</span>` : ""}
            <span id="modal-year-country"></span>
          </div>
          ${d.synopsis ? `<p class="modal-lead">${esc(d.synopsis)}</p>` : ""}
          <div class="modal-actions">
            <button type="button" id="modal-play-btn" class="btn btn-primary" data-focusable="true">${esc(playText)}</button>
            <button type="button" id="modal-party-btn" class="btn btn-ghost" data-focusable="true">Ver con amigos</button>
            ${trailerBtnHTML}
            ${listSectionHTML ? `<button type="button" id="modal-section-btn" class="btn btn-ghost" data-focusable="true">${sectionLabel} <span aria-hidden="true">⌄</span></button>` : ""}
            <button type="button" id="modal-info-btn" class="btn btn-ghost" data-focusable="true">Ver más información</button>
            <button type="button" id="modal-mylist-btn" class="btn btn-ghost" data-focusable="true">${isInMyList(d) ? "✓ En Mi Lista" : "+ Mi Lista"}</button>
          </div>
          <div class="reaction-row">
            <div class="reaction-group" role="group" aria-label="Reacciones">
              ${reactionButton("like", "Me gusta")}
              ${reactionButton("dislike", "No me gusta")}
            </div>
            ${audioButton}
            ${canShowTitleComments(d) ? '<button type="button" id="modal-comments-btn" class="btn btn-ghost" data-focusable="true">Comentarios</button>' : ""}
          </div>
        </div>
      </div>
      <div class="modal-body">
        ${listSectionHTML}
        <h3 id="modal-info-heading" class="section-subhead">Más información</h3>
        <div id="modal-source-wrap"></div>
        <div id="modal-cast-wrap"></div>
        ${similarHTML}
      </div>`;

    document.getElementById("modal-play-btn").addEventListener("click", () => playFromDetail(d, null, null));
    const wpBtn = document.getElementById("modal-party-btn");
    if (wpBtn) wpBtn.addEventListener("click", () => startTvWatchPartyFromDetail(d));
    const tBtn = document.getElementById("modal-trailer-btn");
    if (tBtn) tBtn.addEventListener("click", () => playTrailer(d));
    document.getElementById("modal-mylist-btn").addEventListener("click", () => toggleMyList(d));
    const mBtn = document.getElementById("modal-mute-btn");
    if (mBtn) mBtn.addEventListener("click", () => previewEngine.toggleMute());
    const sectionButton = document.getElementById("modal-section-btn");
    if (sectionButton) sectionButton.addEventListener("click", () => {
      const target = detailContent.querySelector(".season-pills .active, .episode-list .episode-item");
      document.getElementById("modal-episode-count").scrollIntoView({ block: "start" });
      setFocusEl(target);
    });

    const seasonButtons = detailContent.querySelectorAll("[data-season-idx]");
    const episodeList = detailContent.querySelector(".episode-list");
    seasonButtons.forEach((button) => {
      button.addEventListener("click", () => {
        state.detailSeasonIdx = Number(button.dataset.seasonIdx);
        const { episodes } = d.seasons[state.detailSeasonIdx];
        episodeList.innerHTML = episodeButtons(episodes);
        document.getElementById("modal-episode-count").textContent = `Capítulos (${episodes.length})`;
        seasonButtons.forEach((pill) => {
          pill.classList.toggle("active", pill === button);
          pill.setAttribute("aria-pressed", String(pill === button));
        });
      });
    });
    if (episodeList && d.seasons.length) {
      episodeList.addEventListener("click", (event) => {
        const episode = event.target.closest("[data-ep-idx]");
        if (episode) playFromDetail(d, Number(episode.dataset.epIdx), state.detailSeasonIdx);
      });
    }

    detailContent.querySelectorAll("[data-audio-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        playFromDetail(d, Number(btn.dataset.audioIdx), null);
      });
    });

    detailContent.querySelectorAll("[data-similar-key]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rel = state.detailCardMap.get(btn.dataset.similarKey);
        if (rel) openDetail(rel);
      });
    });

    bindReactions(d);
    const ts = d.techSheet || {};
    const sources = [{
      label: "Catálogo",
      summary: d.synopsis,
      fields: ts.fields && ts.fields.length ? ts.fields : [
        ["Año", ts.year], ["País", ts.country], ["Duración", ts.runtime], ["Géneros", ts.genres],
        ["Dirección", ts.directors], ["Guion", ts.writers], ["Producción", ts.producers], ["Reparto", ts.cast]
      ]
    }];
    const addInlineSource = bindSourceTabs(document.getElementById("modal-source-wrap"), "title", sources);
    const infoButton = document.getElementById("modal-info-btn");
    infoButton.addEventListener("click", () => openTitleInfo(d, infoButton, sources));
    const commentsButton = document.getElementById("modal-comments-btn");
    if (commentsButton) commentsButton.addEventListener("click", () => {
      previewEngine.stop();
      window.AndroidTV.openTitleComments(String(d.id), d.title);
    });
    const addSource = (source) => {
      addInlineSource(source);
      sources.push(source);
      if (titleInfoView && titleInfoView.detail === d) addTitleInfoTab(titleInfoView, source);
    };
    renderDetailCast(ts.directors, ts.cast);
    enrichDetailModal(d, addSource);
  }

  const reactionRequests = new Map();
  const pendingReactions = readJSON(STORAGE.pendingReactions, {});
  const reactionNumber = new Intl.NumberFormat("es-CO");

  function bindReactions(detail) {
    const key = cardKey(detail);
    const buttons = detailContent.querySelectorAll("[data-reaction]");
    const viewer = !state.kidsMode ? window.AndroidTV?.getReactionMarker?.(String(detail.id)) : "";
    const canSync = viewer && window.AndroidTV?.getSupabasePublishableKey?.();
    const hasPending = () => Object.prototype.hasOwnProperty.call(pendingReactions, key);
    const update = () => buttons.forEach((button) =>
      button.setAttribute("aria-pressed", String(state.reactions[key] === button.dataset.reaction))
    );
    const setVote = (vote) => {
      if (vote === "like" || vote === "dislike") state.reactions[key] = vote;
      else delete state.reactions[key];
      writeJSON(STORAGE.reactions, state.reactions);
      update();
    };
    const sync = () => {
      if (!canSync || reactionRequests.has(key)) return;
      let sentVote;
      const request = (async () => {
        const write = hasPending();
        sentVote = pendingReactions[key];
        let result = await API.syncTitleReaction(detail.id, viewer, sentVote, write);
        if (!result) return;
        if (!write && !result.vote && state.reactions[key] && !hasPending()) {
          // Migrate a reaction already saved on this TV only if there is no server vote.
          sentVote = state.reactions[key];
          pendingReactions[key] = sentVote;
          writeJSON(STORAGE.pendingReactions, pendingReactions);
          result = await API.syncTitleReaction(detail.id, viewer, sentVote, true);
          if (!result) return;
        }
        if (hasPending() && pendingReactions[key] === sentVote) {
          delete pendingReactions[key];
          writeJSON(STORAGE.pendingReactions, pendingReactions);
        }
        if (!hasPending()) setVote(result.vote);
        if (state.detailData && cardKey(state.detailData) === key) {
          for (const button of detailContent.querySelectorAll("[data-reaction]")) {
            const count = button.querySelector(".reaction-count");
            if (!count || !Number.isSafeInteger(result[button.dataset.reaction])) continue;
            count.textContent = reactionNumber.format(result[button.dataset.reaction]);
            count.hidden = false;
            button.setAttribute("aria-label", `${button.querySelector(".reaction-label").textContent} · ${count.textContent}`);
            button.setAttribute("aria-pressed", String(state.reactions[key] === button.dataset.reaction));
          }
        }
      })().finally(() => {
        reactionRequests.delete(key);
        // Serialize rapid changes from this TV. A failed request keeps its vote for the next visit.
        if (hasPending() && pendingReactions[key] !== sentVote) sync();
      });
      reactionRequests.set(key, request);
    };
    buttons.forEach((button) => button.addEventListener("click", () => {
      const value = button.dataset.reaction;
      const vote = state.reactions[key] === value ? null : value;
      if (canSync) {
        pendingReactions[key] = vote;
        writeJSON(STORAGE.pendingReactions, pendingReactions);
      }
      setVote(vote);
      sync();
    }));
    update();
    sync();
  }

  function bindSourceTabs(container, id, sources) {
    container.innerHTML = `<div class="source-tabs" role="tablist" aria-label="Fuentes"></div>
      <div class="source-panels"></div>`;
    const tabs = container.querySelector(".source-tabs");
    const panels = container.querySelector(".source-panels");
    const add = (source) => {
      const selected = tabs.children.length === 0;
      const key = `${id}-source-${tabs.children.length}`;
      const fields = sourceFields(source);
      if (!source.summary && fields.length === 0 && !selected) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-secondary btn-sm";
      button.id = key + "-tab";
      button.setAttribute("role", "tab");
      button.setAttribute("aria-controls", key);
      button.setAttribute("aria-selected", String(selected));
      button.dataset.focusable = "true";
      button.textContent = source.label;
      tabs.appendChild(button);

      const panel = document.createElement("section");
      panel.id = key;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", button.id);
      panel.hidden = !selected;
      const expandable = source.summary && source.summary.length > 240;
      panel.innerHTML = `${source.summary ? `<p class="modal-synopsis${expandable ? " source-summary collapsed" : ""}">${esc(source.summary)}</p>` : ""}
        ${expandable ? '<button type="button" class="btn btn-ghost btn-sm source-more" data-focusable="true" aria-expanded="false">Ver más</button>' : ""}
        ${renderSourceFields(fields)}
        ${!source.summary && !fields.length ? '<p class="modal-synopsis">Información adicional no disponible.</p>' : ""}`;
      panels.appendChild(panel);
      button.addEventListener("click", () => {
        for (const tab of tabs.children) tab.setAttribute("aria-selected", String(tab === button));
        for (const content of panels.children) content.hidden = content !== panel;
      });
      const more = panel.querySelector(".source-more");
      if (more) more.addEventListener("click", () => {
        const collapsed = panel.querySelector(".source-summary").classList.toggle("collapsed");
        more.setAttribute("aria-expanded", String(!collapsed));
        more.textContent = collapsed ? "Ver más" : "Ver menos";
      });
    };
    sources.forEach(add);
    return add;
  }

  function sourceFields(source) {
    return (source.fields || []).map(([label, value]) =>
      [label, Array.isArray(value) ? value.join(", ") : value]
    ).filter(([, value]) => value);
  }

  function renderSourceFields(fields) {
    return fields.length ? `<dl class="source-fields">${fields.map(([label, value]) =>
      `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`
    ).join("")}</dl>` : "";
  }

  const criollosContext = {
    label: "Señal Colombia",
    sections: [
      { heading: "Una serie sobre lo cotidiano", blocks: [{ text: "Desde 2009, Santiago Rivas recorre Colombia para explorar cómo los objetos, los oficios y las costumbres del día a día se convierten en símbolos de identidad. La serie mira lo popular con humor y recoge las voces de quienes mantienen vivas esas prácticas." }] },
      { heading: "De la arepa a la burocracia", blocks: [{ text: "La arepa, los billetes y el Jabón Rey conviven con asuntos como la jerga, el rebusque y los trámites. Parte de la cuarta temporada surgió de una votación del público en 2015. Sus rodajes pasaron por ciudades como Cartagena, Medellín y Pasto." }] },
      { heading: "Cinco temporadas", blocks: [{ text: "Señal Memoria sitúa a la serie entre los programas más vistos del canal en la segunda década del siglo XXI. La quinta temporada volvió al comercio de barrio, los oficios y la vida en las plazas de mercado." }] }
    ],
    credits: [
      ["Señal Colombia · Historia de la serie", "https://www.senalcolombia.tv/general/httpswwwsenalcolombiatvgeneralimperdible-e-inigualable-llega-nueva-temporada-puros-criollos"],
      ["Señal Colombia · Quinta temporada", "https://www.senalcolombia.tv/documental/senal-colombia-estrena-quinta-temporada-puros-criollos"],
      ["Señal Memoria · La televisión colombiana en el siglo XXI", "https://www.senalmemoria.co/articulos/colombia-television-siglo-XXI"]
    ]
  };

  function canShowTitleComments(detail) {
    return !state.kidsMode && /^[1-9]\d{0,8}$/.test(String(detail.id))
      && Boolean(window.AndroidTV?.getSupabasePublishableKey?.() && window.AndroidTV?.openTitleComments);
  }

  function openTitleInfo(detail, returnButton, sources) {
    previewEngine.stop();
    detailPreviewVisible = false;
    const view = { detail, returnButton, scrollTop: detailScroller.scrollTop, selected: null };
    titleInfoView = view;
    detailContent.hidden = true;
    titleInfoContent.hidden = false;
    detailModal.classList.add("showing-title-info");
    detailModal.setAttribute("aria-labelledby", "title-info-heading");
    const art = detail.backdropUrl || detail.posterUrl;
    const tags = [detail.brand, detail.category, detail.rating].filter(Boolean);
    titleInfoContent.innerHTML = `<aside class="title-info-identity">
      <button type="button" class="btn btn-ghost title-info-back" data-focusable="true">‹ Volver a la ficha</button>
      ${art ? `<img class="title-info-cover" src="${esc(art)}" alt="" />` : ""}
      <h2 id="title-info-heading">${esc(detail.title)}</h2>
      ${tags.length ? `<p>${tags.map(esc).join(" · ")}</p>` : ""}
    </aside>
    <div class="title-info-workspace">
      <div class="title-info-tabs" role="tablist" aria-label="Fuentes y arte"></div>
      <div class="title-info-topics" role="group" aria-label="Secciones del artículo" hidden></div>
      <div class="title-info-reader" role="tabpanel" id="title-info-reader" tabindex="0" data-focusable="true"></div>
      <div class="title-info-position"><span>↑ ↓ Desplazar</span><span class="title-info-progress" role="status"></span></div>
    </div>`;
    view.back = titleInfoContent.querySelector(".title-info-back");
    view.tabs = titleInfoContent.querySelector(".title-info-tabs");
    view.topics = titleInfoContent.querySelector(".title-info-topics");
    view.reader = titleInfoContent.querySelector(".title-info-reader");
    view.progress = titleInfoContent.querySelector(".title-info-progress");
    view.back.addEventListener("click", closeTitleInfo);
    view.reader.addEventListener("scroll", () => updateTitleInfoProgress(view), { passive: true });
    const overview = addTitleInfoTab(view, sources[0]);
    if (String(detail.id) === "1" && /^los puros criollos$/i.test(detail.title)) addTitleInfoTab(view, criollosContext);
    if (art) addTitleInfoTab(view, { label: "Arte", artwork: true });
    sources.slice(1).forEach((source) => addTitleInfoTab(view, source));
    showTitleInfoSource(view, sources[0], overview);
    detailScroller.scrollTop = 0;
    setFocusEl(overview);
  }

  function addTitleInfoTab(view, source) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn title-info-tab";
    button.id = `title-info-tab-${view.tabs.children.length}`;
    button.dataset.focusable = "true";
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", view.reader.id);
    button.setAttribute("aria-selected", "false");
    button.textContent = source.label;
    button.addEventListener("click", () => showTitleInfoSource(view, source, button));
    view.tabs.appendChild(button);
    return button;
  }

  async function showTitleInfoSource(view, source, tab) {
    const selection = { tab, topic: null };
    view.selected = selection;
    for (const button of view.tabs.children) button.setAttribute("aria-selected", String(button === tab));
    view.reader.setAttribute("aria-labelledby", tab.id);
    view.topics.replaceChildren();
    view.topics.hidden = true;
    view.topics.setAttribute("aria-label", "Secciones del artículo");
    view.reader.scrollTop = 0;

    const heading = source.label === "Catálogo" ? "Sobre este título" : source.artwork ? "Arte de la producción" : source.label;
    if (source.artwork) {
      const { backdropUrl, posterUrl } = view.detail;
      view.reader.innerHTML = `<h3>${heading}</h3><div class="title-info-artwork">
        ${backdropUrl ? `<figure><img src="${esc(backdropUrl)}" alt="Imagen panorámica" /></figure>` : ""}
        ${posterUrl && posterUrl !== backdropUrl ? `<figure class="title-info-poster"><img src="${esc(posterUrl)}" alt="Póster oficial" /></figure>` : ""}
      </div>`;
    } else if (source.sections) {
      renderTitleInfoSections(view, heading, source.sections, source.credits.map(([name, url]) =>
        `<p>${esc(name)}<br><span>${esc(url)}</span></p>`).join(""));
    } else {
      const fields = sourceFields(source);
      if (source.label === "Catálogo" && view.detail.seasons.length) {
        fields.push(["Temporadas disponibles", view.detail.seasons.length]);
        fields.push(["Capítulos disponibles", view.detail.seasons.reduce((sum, season) => sum + season.episodes.length, 0)]);
      }
      view.reader.innerHTML = `<h3>${esc(heading)}</h3>
        ${source.summary ? `<p class="title-info-lead">${esc(source.summary)}</p>` : ""}
        ${renderSourceFields(fields)}
        ${!source.summary && !fields.length ? "<p>La ficha no contiene información adicional.</p>" : ""}
        ${source.articleTitle ? '<p class="title-info-loading" role="status">Cargando el artículo…</p>' : ""}`;
    }
    updateTitleInfoProgress(view);
    if (!source.articleTitle) return;

    if (!source.articleRequest) source.articleRequest = API.getWikipediaArticle(source.articleTitle);
    const article = await source.articleRequest;
    if (!article) delete source.articleRequest;
    if (titleInfoView !== view || view.selected !== selection) return;
    const credit = `<p>Wikipedia · ${esc(source.articleTitle)} · Colaboradores de Wikipedia<br>
      Adaptación para TV · CC BY-SA 4.0 · creativecommons.org/licenses/by-sa/4.0/<br>
      <span>${esc(article ? article.url : source.url)}</span></p>`;
    if (article && article.sections.length) {
      renderTitleInfoSections(view, source.articleTitle, article.sections, credit);
    } else {
      view.reader.querySelector(".title-info-loading").textContent = "El artículo completo no está disponible ahora.";
      view.reader.insertAdjacentHTML("beforeend", `<footer class="title-info-credit">${credit}</footer>`);
    }
    updateTitleInfoProgress(view);
  }

  function renderTitleInfoSections(view, title, sections, credits) {
    const renderBlock = (block) => {
      if (block.text) return `<p>${esc(block.text)}</p>`;
      if (block.rows) {
        return `<table><tbody>${block.rows.map((row, index) => {
          const cell = block.header && index === 0 ? "th" : "td";
          return `<tr>${row.map((value) => `<${cell}>${esc(value)}</${cell}>`).join("")}</tr>`;
        }).join("")}</tbody></table>`;
      }
      const list = block.ordered ? "ol" : "ul";
      return `<${list}>${block.items.map((item) => `<li>${esc(item)}</li>`).join("")}</${list}>`;
    };
    view.reader.innerHTML = `<h3>${esc(title)}</h3>
      ${sections.map((section, index) => `<section id="title-info-section-${index}">
        <h4>${esc(section.heading)}</h4>${section.blocks.map(renderBlock).join("")}
      </section>`).join("")}
      <footer class="title-info-credit">${credits}</footer>`;
    if (sections.length < 2) return;
    view.topics.hidden = false;
    sections.forEach((section, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn title-info-topic";
      button.dataset.focusable = "true";
      button.textContent = section.heading;
      button.addEventListener("click", () => {
        view.selected.topic = button;
        setFocusEl(view.reader);
        view.reader.querySelector(`#title-info-section-${index}`).scrollIntoView({ block: "start" });
      });
      view.topics.appendChild(button);
    });
  }

  function updateTitleInfoProgress(view) {
    const { scrollTop, scrollHeight, clientHeight } = view.reader;
    const distance = scrollHeight - clientHeight;
    view.progress.textContent = distance > 1 ? `${Math.round(scrollTop / distance * 100)} %` : "";
    view.progress.parentElement.classList.toggle("can-scroll", distance > 1);
  }

  function closeTitleInfo() {
    const view = titleInfoView;
    if (!view) return;
    titleInfoView = null;
    titleInfoContent.hidden = true;
    titleInfoContent.replaceChildren();
    detailModal.classList.remove("showing-title-info");
    detailContent.hidden = false;
    detailModal.setAttribute("aria-labelledby", "modal-title-heading");
    detailScroller.scrollTop = view.scrollTop;
    setFocusEl(view.returnButton);
    updateDetailPreviewVisibility();
  }

  function moveTitleInfoFocus(key) {
    const view = titleInfoView;
    const focused = currentFocusedEl;
    const { back, tabs, topics, reader, selected } = view;
    const firstTopic = topics.firstElementChild;
    if (focused === reader) {
      if (key === "ArrowLeft" || (key === "ArrowUp" && reader.scrollTop <= 1)) {
        setFocusEl(selected.topic && !selected.topic.hidden ? selected.topic : firstTopic || selected.tab);
      } else if (key === "ArrowUp" || key === "ArrowDown") {
        reader.scrollTop += reader.clientHeight * (key === "ArrowDown" ? 0.72 : -0.72);
      }
    } else if (focused === back) {
      if (key === "ArrowRight" || key === "ArrowDown") setFocusEl(selected.tab);
    } else if (tabs.contains(focused)) {
      if (key === "ArrowLeft") setFocusEl(focused.previousElementSibling || back);
      else if (key === "ArrowRight") setFocusEl(focused.nextElementSibling || focused);
      else if (key === "ArrowUp") setFocusEl(back);
      else if (key === "ArrowDown") {
        if (focused !== selected.tab) focused.click();
        setFocusEl(topics.firstElementChild || reader);
      }
    } else if (topics.contains(focused)) {
      const actions = Array.from(topics.children).filter((button) => !button.hidden);
      const position = actions.indexOf(focused);
      if (key === "ArrowLeft") setFocusEl(actions[position - 1] || selected.tab);
      else if (key === "ArrowRight") setFocusEl(actions[position + 1] || focused);
      else if (key === "ArrowUp") setFocusEl(selected.tab);
      else if (key === "ArrowDown") {
        view.selected.topic = focused;
        setFocusEl(reader);
      }
    }
  }

  async function enrichDetailModal(d, addSource) {
    if (d.mediaType === "audio") return;
    const ext = await API.getExternalMetadata(d);
    if (!ext || state.detailData !== d) return;
    d._enriched = Object.assign({}, d._enriched, ext);
    for (const source of ext.sourceDetails) addSource(source);
    if (ext.imdbRating) {
      document.getElementById("modal-imdb-val").textContent = `${ext.imdbRating} / 10`;
      document.getElementById("modal-imdb-badge").style.display = "inline-flex";
    }
    const country = [ext.year, ext.runtime, ext.country].filter(Boolean);
    document.getElementById("modal-year-country").textContent = country.length ? "· " + country.join(" · ") : "";
    renderDetailCast(ext.directors, ext.castNames);

    if (!d._rottenTomatoes) {
      d._rottenTomatoes = API.getRottenTomatoes(ext.imdbId, ext.wikidataId, !d.isUnitary && d.seasons.length > 0);
    }
    const rotten = await d._rottenTomatoes;
    if (rotten && state.detailData === d) addSource(rotten);
  }

  function renderDetailCast(directors = [], actors = []) {
    const wrap = document.getElementById("modal-cast-wrap");
    const seen = new Set();
    const people = [];
    for (const [names, role] of [[directors, "Dirección"], [actors, "Elenco"]]) {
      for (const name of names) {
        const key = name.toLowerCase();
        if (!name || seen.has(key)) continue;
        seen.add(key);
        people.push({ name, role });
      }
    }
    if (!people.length) return;
    const focusedName = wrap.contains(currentFocusedEl) ? currentFocusedEl.dataset.personName : "";
    wrap.innerHTML = `<h3 class="section-subhead">Reparto y equipo</h3>
      <div class="cast-track">${people.map(({ name, role }, index) =>
        `<button type="button" class="cast-card" data-person="${index}" data-person-name="${esc(name)}" data-focusable="true">
          <span class="cast-avatar-fallback">${esc(personInitials(name))}</span>
          <span class="cast-name">${esc(name)}</span>
          <span class="cast-role${role === "Dirección" ? " dir" : ""}">${esc(role)}</span>
        </button>`
      ).join("")}</div>`;
    const buttons = Array.from(wrap.querySelectorAll("[data-person]"));
    buttons.forEach((button) => {
      button.addEventListener("click", () => openPerson(people[Number(button.dataset.person)], button));
    });
    if (focusedName) {
      const restored = buttons.find((button) => button.dataset.personName === focusedName) || buttons[0];
      setFocusEl(restored);
    }
    if (state.personView && !state.personView.button.isConnected) {
      state.personView.button = buttons.find((button) =>
        button.dataset.personName === state.personView.button.dataset.personName) || buttons[0];
    }
    fillCastCards(directors, actors, buttons);
  }

  async function fillCastCards(directors, actors, buttons) {
    const profiles = await API.enrichCastAndCrew(directors, actors).catch(() => []);
    const byName = new Map(profiles.map((profile) => [profile.name, profile]));
    for (const button of buttons) {
      if (!button.isConnected) continue;
      const profile = byName.get(button.dataset.personName);
      if (profile && profile.photoUrl) showPersonPhoto(button.firstElementChild, profile.photoUrl);
    }
  }

  function showPersonPhoto(initials, url) {
    const photo = document.createElement("img");
    photo.className = "cast-avatar";
    photo.alt = "";
    photo.hidden = true;
    photo.onload = () => {
      photo.hidden = false;
      initials.hidden = true;
    };
    initials.after(photo);
    photo.src = url;
  }

  function personInitials(name) {
    const words = name.trim().split(/\s+/);
    return (words.length > 1 ? words[0][0] + words[words.length - 1][0] : name.slice(0, 2)).toUpperCase();
  }

  async function openPerson(person, button) {
    previewEngine.stop();
    const card = detailModal.querySelector(".modal-card");
    const view = { button, scrollTop: card.scrollTop };
    state.personView = view;
    detailPreviewVisible = false;
    detailModal.classList.add("showing-person");
    detailContent.hidden = true;
    personContent.hidden = false;
    detailModal.setAttribute("aria-labelledby", "person-name");
    personContent.innerHTML = `<div class="person-heading">
        <span class="cast-avatar-fallback">${esc(personInitials(person.name))}</span>
        <div><h2 id="person-name" class="modal-title">${esc(person.name)}</h2><p>${esc(person.role)}</p></div>
      </div>
      <button type="button" class="btn btn-secondary" data-focusable="true">Volver a la ficha</button>
      <div id="person-sources" role="status">Consultando fuentes públicas…</div>`;
    personContent.querySelector("button").addEventListener("click", closePerson);
    card.scrollTop = 0;
    setFocusEl(getModalFocusables()[0]);

    const profile = await API.enrichPerson(person.name, person.role).catch(() => null);
    if (state.personView !== view) return;
    const sources = document.getElementById("person-sources");
    sources.removeAttribute("role");
    if (profile && profile.photoUrl) showPersonPhoto(personContent.querySelector(".cast-avatar-fallback"), profile.photoUrl);
    if (profile && profile.sourceDetails.length) {
      const biography = profile.sourceDetails.filter((source) => source.summary);
      const otherSources = profile.sourceDetails.filter((source) => !source.summary);
      bindSourceTabs(sources, "person", biography.concat(otherSources));
    }
    else sources.textContent = "No encontramos información adicional en las fuentes consultadas.";
  }

  function closePerson() {
    const view = state.personView;
    if (!view) return;
    state.personView = null;
    personContent.hidden = true;
    personContent.replaceChildren();
    detailModal.classList.remove("showing-person");
    detailContent.hidden = false;
    detailModal.setAttribute("aria-labelledby", "modal-title-heading");
    detailModal.querySelector(".modal-card").scrollTop = view.scrollTop;
    const focusables = getModalFocusables();
    setFocusEl(focusables.includes(view.button) ? view.button : focusables[0]);
    updateDetailPreviewVisibility();
  }

  function closeDetail() {
    if (titleInfoView) closeTitleInfo();
    if (state.personView) closePerson();
    state.detailRequest = null;
    previewEngine.stop();
    detailModal.classList.remove("open");
    detailPreviewVisible = false;
    state.detailData = null;
    state.focus.zone = state.focus.returnZone || (state.tab === "inicio" ? "hero" : "grid");
    applyFocus();
    if (state.tab === "inicio" && state.spotlightCard) {
      previewEngine.schedule(state.spotlightCard, "hero", 900);
    }
  }

  function openExitDialog() {
    previewEngine.stop();
    state.focus.returnZone = state.focus.zone;
    exitModal.classList.add("open");
    state.focus.zone = "exit";
    state.focus.exitIdx = 0;
    applyFocus();
  }

  function closeExitDialog() {
    exitModal.classList.remove("open");
    state.focus.zone = state.focus.returnZone || "rail";
    applyFocus();
    if (!isAnyModalOpen() && state.tab === "inicio" && state.spotlightCard) {
      previewEngine.schedule(state.spotlightCard, "hero", 900);
    }
  }

  function isAnyModalOpen() {
    return (
      detailModal.classList.contains("open") ||
      exitModal.classList.contains("open") ||
      tvOnboardingModal.classList.contains("open") ||
      tvProvidersModal.classList.contains("open") ||
      tvAddonModal.classList.contains("open")
    );
  }

  /* ===================== TV Onboarding, Providers & Addon Install ===================== */
  const tvObState = {
    open: false,
    step: 1,
    termsAccepted: false,
    busy: false,
    error: "",
    portalHint: "",
    focusIdx: 0,
    allowCancel: false
  };
  const tvProvState = { open: false, focusIdx: 0 };
  const tvAddonState = { open: false, loading: false, error: "", provider: null, focusIdx: 0 };

  function providerTypeLabel(type) {
    if (type === "drupal_vod") return "Catálogo CMS";
    if (type === "m3u") return "Lista M3U / IPTV";
    if (type === "json_catalog") return "Catálogo JSON";
    if (type === "demo_cc") return "Creative Commons";
    return "Fuente externa";
  }

  function getTvPortalUrl() {
    const raw = window.AndroidTV?.getAddonPortalUrl?.() || "";
    return raw ? raw.replace(/\/+$/, "") + "/" : "";
  }

  function getOverlayFocusables(overlay) {
    if (!overlay || !overlay.classList.contains("open")) return [];
    return Array.from(overlay.querySelectorAll("[data-focusable='true']")).filter(
      (el) => !el.disabled && el.getClientRects().length
    );
  }

  function moveLinearOverlayFocus(overlay, idxKey, key) {
    const els = getOverlayFocusables(overlay);
    if (!els.length) return;
    let idx = els.indexOf(currentFocusedEl);
    if (idx < 0) idx = Math.max(0, Math.min(els.length - 1, idxKey.val));
    if (key === "ArrowDown" || key === "ArrowRight") idx = Math.min(els.length - 1, idx + 1);
    else if (key === "ArrowUp" || key === "ArrowLeft") idx = Math.max(0, idx - 1);
    idxKey.val = idx;
    setFocusEl(els[idx]);
  }

  function restoreTvMainFocus() {
    if (state.tab === "inicio") {
      state.focus.zone = state.heroItems.length ? "hero" : (getRowTracks().length ? "rows" : "rail");
      state.focus.heroIdx = 0;
    } else if (state.tab === "buscar") {
      state.focus.zone = "search-kb";
    } else {
      state.focus.zone = "grid";
      state.focus.gridIdx = 0;
    }
    applyFocus();
  }

  function focusTvOnboardingPrimary() {
    const els = getOverlayFocusables(tvOnboardingModal);
    const primaryIdx = els.findIndex((el) => el.classList.contains("btn-primary") && !el.disabled);
    tvObState.focusIdx = primaryIdx >= 0 ? primaryIdx : 0;
  }

  function openTvOnboarding(startStep) {
    previewEngine.stop();
    const pState = API.getProviderState();
    tvObState.open = true;
    tvObState.termsAccepted = Boolean(pState.termsAccepted);
    tvObState.step = startStep || (pState.termsAccepted ? 4 : 1);
    tvObState.busy = false;
    tvObState.error = "";
    tvObState.portalHint = "";
    tvObState.allowCancel = Boolean(pState.providers.length);
    tvObState.focusIdx = 0;
    tvOnboardingModal.classList.add("open");
    state.focus.zone = "onboarding";
    renderTvOnboarding();
    focusTvOnboardingPrimary();
    applyFocus();
  }

  function closeTvOnboarding() {
    tvObState.open = false;
    tvOnboardingModal.classList.remove("open");
    restoreTvMainFocus();
  }

  function renderTvOnboarding() {
    const dots = [1, 2, 3, 4].map((s) =>
      `<span class="tv-ob-dot${s === tvObState.step ? " active" : (s < tvObState.step ? " done" : "")}"></span>`
    ).join("");
    let body = "";
    if (tvObState.step === 1) {
      body = `
        <div class="tv-ob-brand"><img src="assets/openrtv-icon.svg" alt="" /></div>
        <h2 class="tv-ob-title">Bienvenido a Open<span style="color:#00eaff;font-weight:500;">RTV</span> Colombia TV</h2>
        <p class="tv-ob-text">Radio, TV y Memoria en un reproductor rápido y optimizado para tu televisor con control remoto.</p>
        <div class="tv-ob-actions">
          <button type="button" id="tv-ob-next" class="btn btn-primary" data-focusable="true">Siguiente ›</button>
          ${tvObState.allowCancel ? '<button type="button" id="tv-ob-cancel" class="btn btn-ghost" data-focusable="true">Cancelar</button>' : ""}
        </div>`;
    } else if (tvObState.step === 2) {
      body = `
        <h2 class="tv-ob-title" style="font-size:24px;">Complementos modulares</h2>
        <p class="tv-ob-text">Open RTV Colombia TV se distribuye sin catálogos de terceros preinstalados. Agrega únicamente las fuentes autorizadas que elijas.</p>
        <div class="tv-ob-features">
          <div class="tv-ob-feature"><strong>1 · Auto-configurar</strong><span>Activa catálogo bajo demanda, pódcast y 5 canales en vivo con un solo clic.</span></div>
          <div class="tv-ob-feature"><strong>2 · Enlaces openrtv://</strong><span>Compatible con manifiestos JSON, servidores CMS y listas M3U/IPTV.</span></div>
          <div class="tv-ob-feature"><strong>3 · Control remoto</strong><span>Navegación D-pad, búsqueda por voz y reproductor nativo Media3.</span></div>
        </div>
        <div class="tv-ob-actions">
          <button type="button" id="tv-ob-prev" class="btn btn-ghost" data-focusable="true">‹ Atrás</button>
          <button type="button" id="tv-ob-next" class="btn btn-primary" data-focusable="true">Siguiente ›</button>
        </div>`;
    } else if (tvObState.step === 3) {
      body = `
        <h2 class="tv-ob-title" style="font-size:24px;">Términos y condiciones</h2>
        <div class="tv-ob-terms">
          <p><strong>1. Reproductor independiente.</strong> Open RTV Colombia TV es solo una aplicación de reproducción multimedia; no aloja ni redistribuye contenido protegido.</p>
          <p><strong>2. Responsabilidad de las fuentes.</strong> Al continuar declaras contar con autorización legal para reproducir el contenido de los complementos o URLs que configures.</p>
          <p><strong>3. Uso personal.</strong> Open RTV Colombia TV no mantiene afiliación comercial con los proveedores externos que el usuario añada.</p>
        </div>
        <div class="tv-ob-actions">
          <button type="button" id="tv-ob-prev" class="btn btn-ghost" data-focusable="true">‹ Atrás</button>
          <button type="button" id="tv-ob-accept" class="btn btn-primary" data-focusable="true">Aceptar y continuar ›</button>
        </div>`;
    } else {
      const portalUrl = getTvPortalUrl();
      body = `
        <h2 class="tv-ob-title" style="font-size:24px;">Configurar fuentes en TV</h2>
        <p class="tv-ob-text">Elige cómo deseas configurar Open RTV Colombia TV. Con la primera opción todo queda listo en un clic.</p>
        <div class="tv-ob-stack">
          <button type="button" id="tv-ob-autoconfig" class="btn btn-primary" data-focusable="true"${tvObState.busy ? " disabled" : ""}>
            ${tvObState.busy ? "Consultando portal…" : "⚡ Auto-configurar desde el portal (1 clic)"}
          </button>
          <button type="button" id="tv-ob-open-portal" class="btn btn-secondary" data-focusable="true"${tvObState.busy ? " disabled" : ""}>
            🌐 Abrir configurador web
          </button>
          <button type="button" id="tv-ob-manual-url" class="btn btn-secondary" data-focusable="true"${tvObState.busy ? " disabled" : ""}>
            🔗 Pegar URL de manifiesto o enlace openrtv://
          </button>
          <button type="button" id="tv-ob-demo" class="btn btn-ghost" data-focusable="true"${tvObState.busy ? " disabled" : ""}>
            🎬 Usar catálogo libre (Creative Commons)
          </button>
        </div>
        ${tvObState.portalHint ? `<div class="tv-ob-portal-hint">${esc(tvObState.portalHint)}</div>` : (portalUrl ? `<div class="tv-ob-portal-hint">Portal: ${esc(portalUrl)}?target=tv</div>` : "")}
        ${tvObState.error ? `<div class="tv-ob-error">${esc(tvObState.error)}</div>` : ""}
        <div class="tv-ob-actions">
          ${tvObState.allowCancel
            ? '<button type="button" id="tv-ob-cancel" class="btn btn-ghost" data-focusable="true">Cancelar</button>'
            : '<button type="button" id="tv-ob-prev" class="btn btn-ghost" data-focusable="true">‹ Atrás</button>'}
        </div>`;
    }
    tvOnboardingContent.innerHTML = `<div class="tv-ob-dots">${dots}</div>${body}`;

    const nextBtn = document.getElementById("tv-ob-next");
    if (nextBtn) nextBtn.addEventListener("click", () => { tvObState.step++; tvObState.error = ""; renderTvOnboarding(); focusTvOnboardingPrimary(); applyFocus(); });
    const prevBtn = document.getElementById("tv-ob-prev");
    if (prevBtn) prevBtn.addEventListener("click", () => { tvObState.step = Math.max(1, tvObState.step - 1); tvObState.error = ""; renderTvOnboarding(); focusTvOnboardingPrimary(); applyFocus(); });
    const cancelBtn = document.getElementById("tv-ob-cancel");
    if (cancelBtn) cancelBtn.addEventListener("click", closeTvOnboarding);
    const acceptBtn = document.getElementById("tv-ob-accept");
    if (acceptBtn) {
      acceptBtn.addEventListener("click", () => {
        const st = API.getProviderState();
        st.termsAccepted = true;
        API.saveProviderState(st);
        tvObState.termsAccepted = true;
        tvObState.step = 4;
        renderTvOnboarding();
        focusTvOnboardingPrimary();
        applyFocus();
      });
    }
    const autoBtn = document.getElementById("tv-ob-autoconfig");
    if (autoBtn) {
      autoBtn.addEventListener("click", () => {
        const portalUrl = getTvPortalUrl();
        if (!portalUrl) {
          tvObState.error = "No hay un portal configurado en esta compilación.";
          renderTvOnboarding();
          applyFocus();
          return;
        }
        handleTvAddonDeepLink({ manifest: `${portalUrl}manifests/medios-publicos-co.json`, name: "" });
      });
    }
    const portalBtn = document.getElementById("tv-ob-open-portal");
    if (portalBtn) {
      portalBtn.addEventListener("click", () => {
        const portalUrl = getTvPortalUrl();
        if (!portalUrl) {
          tvObState.error = "No hay un portal configurado en esta compilación.";
          renderTvOnboarding();
          applyFocus();
          return;
        }
        const tvUrl = `${portalUrl}?target=tv`;
        const opened = Boolean(window.AndroidTV?.openExternalUrl?.(tvUrl));
        tvObState.portalHint = opened
          ? `Abriendo ${tvUrl} en el navegador del TV…`
          : `Este TV no tiene navegador. Abre ${tvUrl} en tu teléfono o usa «Auto-configurar (1 clic)».`;
        renderTvOnboarding();
        applyFocus();
      });
    }
    const manualBtn = document.getElementById("tv-ob-manual-url");
    if (manualBtn) {
      manualBtn.addEventListener("click", () => {
        if (window.AndroidTV?.openNativeUrlInput) {
          window.AndroidTV.openNativeUrlInput("");
        } else {
          tvObState.error = "Entrada manual no disponible en este entorno.";
          renderTvOnboarding();
          applyFocus();
        }
      });
    }
    const demoBtn = document.getElementById("tv-ob-demo");
    if (demoBtn) {
      demoBtn.addEventListener("click", () => {
        const demo = API.createDemoProvider();
        API.addProvider(demo, { activate: true, termsAccepted: true });
        closeTvOnboarding();
        showToast("Catálogo libre activado");
        switchTab("inicio");
      });
    }
  }

  async function handleTvManualProviderUrl(raw) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) return;
    const deep = API.parseOpenRtvUri?.(trimmed);
    if (deep) {
      handleTvAddonDeepLink(deep);
      return;
    }
    if (!tvObState.open) {
      openTvOnboarding(4);
    }
    tvObState.busy = true;
    tvObState.error = "";
    renderTvOnboarding();
    applyFocus();
    try {
      const res = await API.probeProvider(trimmed, "");
      tvObState.busy = false;
      if (!res || !res.ok || !res.provider) {
        tvObState.error = (res && res.error) || "No se pudo conectar con esa URL.";
        renderTvOnboarding();
        applyFocus();
        return;
      }
      API.addProvider(res.provider, { activate: true, termsAccepted: true });
      closeTvOnboarding();
      showToast(`Fuente activada: ${res.provider.name}`);
      switchTab("inicio");
    } catch (_) {
      tvObState.busy = false;
      tvObState.error = "Error de red al verificar la URL.";
      renderTvOnboarding();
      applyFocus();
    }
  }

  function openTvProvidersModal() {
    previewEngine.stop();
    tvProvState.open = true;
    tvProvState.focusIdx = 0;
    tvProvidersModal.classList.add("open");
    state.focus.zone = "providers";
    renderTvProvidersModal();
    applyFocus();
  }

  function closeTvProvidersModal() {
    tvProvState.open = false;
    tvProvidersModal.classList.remove("open");
    restoreTvMainFocus();
  }

  function renderTvProvidersModal() {
    const st = API.getProviderState();
    const hasDemo = st.providers.some((p) => p && p.type === "demo_cc");
    tvProvidersContent.innerHTML = `
      <h2 class="tv-ob-title" style="font-size:24px;">Fuentes configuradas</h2>
      <p class="tv-ob-text" style="margin-bottom:10px;">Cambia, agrega o elimina tus complementos en este televisor.</p>
      <div class="tv-prov-list">
        ${st.providers.map((p) => {
          const isActive = p.id === st.activeProviderId;
          const sub = [providerTypeLabel(p.type), p.baseUrl || p.url].filter(Boolean).join(" · ");
          return `<div class="tv-prov-row${isActive ? " active" : ""}">
            <button type="button" class="tv-prov-select" data-tv-prov-use="${esc(p.id)}" data-focusable="true">
              <div class="tv-prov-name">${esc(p.name)}${isActive ? '<span class="tv-prov-badge">Activa</span>' : ""}</div>
              <div class="tv-prov-sub">${esc(sub)}</div>
            </button>
            <button type="button" class="btn btn-ghost btn-sm" data-tv-prov-del="${esc(p.id)}" data-focusable="true">Eliminar</button>
          </div>`;
        }).join("") || '<p class="tv-ob-text">Aún no hay fuentes configuradas.</p>'}
      </div>
      <div class="tv-ob-actions">
        <button type="button" id="tv-prov-add" class="btn btn-primary" data-focusable="true">+ Agregar fuente</button>
        ${!hasDemo ? '<button type="button" id="tv-prov-demo" class="btn btn-secondary" data-focusable="true">Agregar catálogo libre</button>' : ""}
        <button type="button" id="tv-prov-close" class="btn btn-ghost" data-focusable="true">Cerrar</button>
      </div>`;

    tvProvidersContent.querySelectorAll("[data-tv-prov-use]").forEach((btn) => {
      btn.addEventListener("click", () => {
        API.setActiveProvider(btn.dataset.tvProvUse);
        closeTvProvidersModal();
        showToast("Fuente activada");
        switchTab("inicio");
      });
    });
    tvProvidersContent.querySelectorAll("[data-tv-prov-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = API.removeProvider(btn.dataset.tvProvDel);
        if (!next.providers.length) {
          closeTvProvidersModal();
          openTvOnboarding(4);
          return;
        }
        renderTvProvidersModal();
        applyFocus();
      });
    });
    const addBtn = document.getElementById("tv-prov-add");
    if (addBtn) addBtn.addEventListener("click", () => { tvProvState.open = false; tvProvidersModal.classList.remove("open"); openTvOnboarding(4); });
    const demoBtn = document.getElementById("tv-prov-demo");
    if (demoBtn) demoBtn.addEventListener("click", () => { API.addProvider(API.createDemoProvider(), { activate: true, termsAccepted: true }); closeTvProvidersModal(); switchTab("inicio"); });
    const closeBtn = document.getElementById("tv-prov-close");
    if (closeBtn) closeBtn.addEventListener("click", closeTvProvidersModal);
  }

  function closeTvAddonModal() {
    tvAddonState.open = false;
    tvAddonState.loading = false;
    tvAddonState.provider = null;
    tvAddonState.error = "";
    tvAddonModal.classList.remove("open");
    if (tvObState.open) {
      state.focus.zone = "onboarding";
      applyFocus();
    } else if (tvProvState.open) {
      state.focus.zone = "providers";
      applyFocus();
    } else {
      restoreTvMainFocus();
    }
  }

  function renderTvAddonModal() {
    if (tvAddonState.loading) {
      tvAddonContent.innerHTML = `
        <h2 class="tv-ob-title" style="font-size:22px;">Leyendo complemento…</h2>
        <p class="tv-ob-text">Verificando el manifiesto externo de forma segura.</p>
        <div class="tv-ob-actions">
          <button type="button" id="tv-addon-cancel" class="btn btn-ghost" data-focusable="true">Cancelar</button>
        </div>`;
      const cancelBtn = document.getElementById("tv-addon-cancel");
      if (cancelBtn) cancelBtn.addEventListener("click", closeTvAddonModal);
      return;
    }
    if (tvAddonState.error || !tvAddonState.provider) {
      tvAddonContent.innerHTML = `
        <h2 class="tv-ob-title" style="font-size:22px;">No se pudo instalar</h2>
        <div class="tv-ob-error">${esc(tvAddonState.error || "Configuración inválida.")}</div>
        <div class="tv-ob-actions">
          <button type="button" id="tv-addon-close" class="btn btn-primary" data-focusable="true">Cerrar</button>
        </div>`;
      const closeBtn = document.getElementById("tv-addon-close");
      if (closeBtn) closeBtn.addEventListener("click", closeTvAddonModal);
      return;
    }
    const p = tvAddonState.provider;
    const modLabels = { movies: "Películas", series: "Series", live: "En Vivo", podcast: "Pódcast", kids: "Infantil" };
    const enabledMods = p.modules
      ? Object.entries(p.modules).filter(([, v]) => Boolean(v)).map(([k]) => modLabels[k]).filter(Boolean)
      : [];
    const hostLine = p.baseUrl || p.url || "";
    const liveCount = (Array.isArray(p.liveTermIds) ? p.liveTermIds.length : 0) + (Array.isArray(p.extraLive) ? p.extraLive.length : 0);
    tvAddonContent.innerHTML = `
      <h2 class="tv-ob-title" style="font-size:24px;">Instalar complemento</h2>
      <p class="tv-ob-text" style="margin-bottom:8px;">Confirma los datos para activarlo en Open RTV Colombia TV.</p>
      <div class="tv-addon-box">
        <div class="tv-prov-name">${esc(p.name)} <span class="tv-prov-badge">v${esc(p.version || "1.0.0")}</span></div>
        ${p.description ? `<div style="margin-top:6px;">${esc(p.description)}</div>` : ""}
        <div class="tv-addon-meta">
          <span><strong>Tipo:</strong> ${esc(providerTypeLabel(p.type))}</span>
          ${hostLine ? `<span><strong>Origen:</strong> ${esc(hostLine)}</span>` : ""}
          ${liveCount > 0 ? `<span><strong>Canales en vivo:</strong> ${liveCount} señales configuradas</span>` : ""}
          ${enabledMods.length ? `<span><strong>Módulos:</strong> ${esc(enabledMods.join(" · "))}</span>` : ""}
        </div>
      </div>
      <div class="tv-ob-actions">
        <button type="button" id="tv-addon-install" class="btn btn-primary" data-focusable="true">⚡ Instalar y activar</button>
        <button type="button" id="tv-addon-cancel" class="btn btn-ghost" data-focusable="true">Cancelar</button>
      </div>`;
    const installBtn = document.getElementById("tv-addon-install");
    if (installBtn) {
      installBtn.addEventListener("click", () => {
        API.addProvider(p, { activate: true, termsAccepted: true });
        tvAddonState.open = false;
        tvAddonState.provider = null;
        tvAddonModal.classList.remove("open");
        tvObState.open = false;
        tvOnboardingModal.classList.remove("open");
        tvProvState.open = false;
        tvProvidersModal.classList.remove("open");
        showToast(`Complemento activado: ${p.name}`);
        switchTab("inicio");
      });
    }
    const cancelBtn = document.getElementById("tv-addon-cancel");
    if (cancelBtn) cancelBtn.addEventListener("click", closeTvAddonModal);
  }

  async function handleTvAddonDeepLink(payload) {
    if (!payload) return;
    previewEngine.stop();
    tvAddonState.open = true;
    tvAddonState.error = "";
    tvAddonState.provider = null;
    tvAddonState.focusIdx = 0;
    tvAddonModal.classList.add("open");
    state.focus.zone = "addon";

    if (payload.config) {
      tvAddonState.loading = false;
      const decoded = API.decodeAddonConfig(payload.config);
      if (!decoded || !decoded.ok || !decoded.provider) {
        tvAddonState.error = (decoded && decoded.error) || "Configuración de complemento inválida.";
      } else {
        tvAddonState.provider = decoded.provider;
      }
      renderTvAddonModal();
      applyFocus();
      return;
    }

    if (payload.manifest) {
      tvAddonState.loading = true;
      renderTvAddonModal();
      applyFocus();
      try {
        const res = await API.probeProvider(payload.manifest, payload.name || "");
        tvAddonState.loading = false;
        if (!res || !res.ok || !res.provider) {
          tvAddonState.error = (res && res.error) || "No se pudo leer el manifiesto.";
        } else {
          tvAddonState.provider = res.provider;
        }
      } catch (_) {
        tvAddonState.loading = false;
        tvAddonState.error = "Error de red al descargar el manifiesto del complemento.";
      }
      renderTvAddonModal();
      applyFocus();
    }
  }

  /* ===================== Delegated Dynamic DOM Events ===================== */
  appContent.addEventListener("click", (e) => {
    const heroBtn = e.target.closest("#hero-play, #hero-info, #hero-list, #hero-mute");
    if (heroBtn) {
      const active = state.spotlightCard || state.heroItems[state.heroIndex];
      if (heroBtn.id === "hero-play") playFromCard(active);
      else if (heroBtn.id === "hero-info") openDetail(active);
      else if (heroBtn.id === "hero-list") toggleMyList(active);
      else if (heroBtn.id === "hero-mute") previewEngine.toggleMute();
      return;
    }
    const cardEl = e.target.closest("[data-card-key]");
    if (cardEl) {
      const card = state.cardIndex.get(cardEl.dataset.cardKey);
      if (card) openDetail(card);
      return;
    }
    const liveEl = e.target.closest("[data-live-idx]");
    if (liveEl) {
      const ch = state.liveChannels[Number(liveEl.dataset.liveIdx)];
      if (ch) playLiveChannel(ch);
      return;
    }
    if (e.target.closest("#empty-home-btn")) {
      switchTab("inicio");
    }
  });

  function bindDynamicEvents() {
    if (currentFocusedEl && !currentFocusedEl.isConnected) currentFocusedEl = null;
  }

  function switchTab(tab) {
    if (state.kidsMode && ["peliculas", "series", "documentales", "podcast"].includes(tab)) {
      tab = "infantil";
    }
    if (detailModal.classList.contains("open")) closeDetail();
    previewEngine.stop();
    state.tab = tab;
    state.currentGridItems = [];
    tvRail.classList.remove("expanded");
    window.scrollTo({ top: 0, behavior: "instant" });
    state.focus.zone = tab === "inicio" ? "hero" : tab === "buscar" ? "search-kb" : "grid";
    state.focus.gridIdx = 0;
    state.focus.heroIdx = 0;
    if (tab === "buscar") {
      state.focus.kbRow = 2;
      state.focus.kbCol = 0;
    }
    loadAndRenderCurrentTab();
  }

  function toggleKidsMode() {
    state.kidsMode = !state.kidsMode;
    writeJSON(STORAGE.kids, state.kidsMode);
    updateRailUI();
    showToast(state.kidsMode ? "Perfil Niños activado" : "Perfil General activado");
    switchTab("inicio");
  }

  /* ===================== 2D D-Pad Spatial Navigation Engine ===================== */
  function getRailButtons() {
    if (!cachedRailBtns) {
      cachedRailBtns = Array.from(tvRail.querySelectorAll(".rail-btn[data-focusable='true']"));
    }
    return cachedRailBtns;
  }
  function enterRail() {
    const focus = state.focus;
    focus.returnZone = focus.zone;
    focus.railIdx = Math.max(0, getRailButtons().findIndex((button) => button.dataset.tab === state.tab));
    focus.zone = "rail";
  }

  function getRowTracks() {
    if (!cachedRowTracks || (cachedRowTracks.length && !cachedRowTracks[0].isConnected)) {
      cachedRowTracks = Array.from(appContent.querySelectorAll(".row-track"));
    }
    return cachedRowTracks;
  }
  function getGridItems() {
    if (state.tab === "buscar") {
      return Array.from(
        appContent.querySelectorAll("#search-results-area [data-focusable='true']")
      );
    }
    return Array.from(
      appContent.querySelectorAll("#catalog-grid [data-focusable='true'], #live-grid [data-focusable='true'], #empty-home-btn, #retry-load-btn")
    );
  }
  function getKbKey(r, c) {
    return document.querySelector(`.kb-key[data-kb-r="${r}"][data-kb-c="${c}"]`);
  }
  function getModalFocusables() {
    const content = titleInfoView ? titleInfoContent : state.personView ? personContent : detailContent;
    const contentEls = Array.from(content.querySelectorAll("[data-focusable='true']"))
      .filter((element) => !element.disabled && !element.closest("[hidden]") && element.getClientRects().length);
    const closeBtn = document.getElementById("detail-close");
    if (closeBtn && !titleInfoView) contentEls.push(closeBtn);
    return contentEls;
  }
  function moveModalFocus(key) {
    const focusables = getModalFocusables();
    if (!focusables.includes(currentFocusedEl)) {
      setFocusEl(focusables[0]);
      return;
    }

    const current = currentFocusedEl.getBoundingClientRect();
    const x = (current.left + current.right) / 2;
    const y = (current.top + current.bottom) / 2;
    const horizontal = key === "ArrowLeft" || key === "ArrowRight";
    const forward = key === "ArrowRight" || key === "ArrowDown";
    const column = horizontal ? null : (modalFocusColumn ?? x);
    const candidates = [];

    for (const button of focusables) {
      if (button === currentFocusedEl) continue;
      const rect = button.getBoundingClientRect();
      const dx = (rect.left + rect.right) / 2 - x;
      const dy = (rect.top + rect.bottom) / 2 - y;
      if (horizontal) {
        if ((forward ? dx > 0 : dx < 0) && rect.top < y && rect.bottom > y) {
          candidates.push({ button, distance: Math.abs(dx), offset: Math.abs(dy) });
        }
        continue;
      }
      if (forward ? rect.top < y : rect.bottom > y) continue;
      const track = button.closest(".cast-track");
      const trackRect = track && track.getBoundingClientRect();
      if (trackRect && (rect.right <= trackRect.left || rect.left >= trackRect.right)) continue;
      candidates.push({
        button,
        distance: forward ? rect.top - y : y - rect.bottom,
        offset: Math.abs(x + dx - column)
      });
    }

    if (!candidates.length) return;
    const nearestRow = Math.min(...candidates.map(({ distance }) => distance));
    const next = horizontal
      ? candidates.sort((a, b) => a.distance - b.distance)[0]
      : candidates.filter(({ distance }) => distance <= nearestRow + 8).sort((a, b) => a.offset - b.offset)[0];
    setFocusEl(next.button);
    modalFocusColumn = column;
  }

  function getExitFocusables() {
    return Array.from(exitModal.querySelectorAll("[data-focusable='true']"));
  }

  function setFocusEl(el) {
    if (el !== currentFocusedEl) modalFocusColumn = null;
    if (currentFocusedEl && currentFocusedEl.isConnected) {
      currentFocusedEl.classList.remove("tv-focused");
    }
    currentFocusedEl = el || null;
    if (!el) return;
    el.classList.add("tv-focused");
    try {
      const inModal = detailModal.contains(el);
      el.scrollIntoView({ behavior: "auto", block: "nearest", inline: inModal ? "nearest" : "center" });
    } catch (_) {
      el.scrollIntoView(false);
    }
    tvRail.classList.toggle("expanded", state.focus.zone === "rail");
    const actionsEl = (heroDom && heroDom.actionsEl) || document.getElementById("hero-actions");
    if (actionsEl && actionsEl.isConnected) {
      actionsEl.classList.toggle("dimmed", state.focus.zone === "rows");
    }
  }

  function applyFocus() {
    const f = state.focus;
    if (f.zone === "addon" && tvAddonModal.classList.contains("open")) {
      const els = getOverlayFocusables(tvAddonModal);
      if (els.length) {
        tvAddonState.focusIdx = Math.max(0, Math.min(els.length - 1, tvAddonState.focusIdx));
        setFocusEl(els[tvAddonState.focusIdx]);
      }
      return;
    }
    if (f.zone === "providers" && tvProvidersModal.classList.contains("open")) {
      const els = getOverlayFocusables(tvProvidersModal);
      if (els.length) {
        tvProvState.focusIdx = Math.max(0, Math.min(els.length - 1, tvProvState.focusIdx));
        setFocusEl(els[tvProvState.focusIdx]);
      }
      return;
    }
    if (f.zone === "onboarding" && tvOnboardingModal.classList.contains("open")) {
      const els = getOverlayFocusables(tvOnboardingModal);
      if (els.length) {
        tvObState.focusIdx = Math.max(0, Math.min(els.length - 1, tvObState.focusIdx));
        setFocusEl(els[tvObState.focusIdx]);
      }
      return;
    }
    if (f.zone === "exit" && exitModal.classList.contains("open")) {
      const els = getExitFocusables();
      f.exitIdx = Math.max(0, Math.min(els.length - 1, f.exitIdx));
      setFocusEl(els[f.exitIdx]);
      return;
    }
    if (f.zone === "modal" && detailModal.classList.contains("open")) {
      const els = getModalFocusables();
      setFocusEl(els.includes(currentFocusedEl) ? currentFocusedEl : els[0]);
      return;
    }
    if (f.zone === "rail") {
      const els = getRailButtons();
      f.railIdx = Math.max(0, Math.min(els.length - 1, f.railIdx));
      setFocusEl(els[f.railIdx]);
      return;
    }
    if (f.zone === "search-kb") {
      f.kbRow = Math.max(0, Math.min(KB_ROWS.length - 1, f.kbRow));
      const rowLen = KB_ROWS[f.kbRow].length;
      f.kbCol = Math.max(0, Math.min(rowLen - 1, f.kbCol));
      setFocusEl(getKbKey(f.kbRow, f.kbCol));
      return;
    }
    if (f.zone === "hero" && state.tab === "inicio") {
      const els = Array.from(appContent.querySelectorAll(".hero-actions [data-focusable='true']"));
      if (!els.length) return;
      f.heroIdx = Math.max(0, Math.min(els.length - 1, f.heroIdx));
      setFocusEl(els[f.heroIdx]);
      return;
    }
    if (f.zone === "rows" && state.tab === "inicio") {
      const tracks = getRowTracks();
      if (!tracks.length) return;
      f.rowIdx = Math.max(0, Math.min(tracks.length - 1, f.rowIdx));
      const track = tracks[f.rowIdx];
      const key = track.dataset.track || String(f.rowIdx);
      const cards = Array.from(track.querySelectorAll("[data-focusable='true']"));
      const col = Math.max(0, Math.min(cards.length - 1, f.rowColMemory[key] || 0));
      f.rowColMemory[key] = col;
      const focusedCardEl = cards[col];
      setFocusEl(focusedCardEl);
      if (focusedCardEl && focusedCardEl.dataset.cardKey) {
        const card = state.cardIndex.get(focusedCardEl.dataset.cardKey);
        if (card) spotlightCard(card, 900);
      }
      return;
    }
    if (f.zone === "grid") {
      const els = getGridItems();
      if (!els.length) {
        f.zone = state.tab === "buscar" ? "search-kb" : "rail";
        applyFocus();
        return;
      }
      f.gridIdx = Math.max(0, Math.min(els.length - 1, f.gridIdx));
      setFocusEl(els[f.gridIdx]);
    }
  }

  function estimateGridColumns(els) {
    if (els.length < 2) return 1;
    const top0 = els[0].getBoundingClientRect().top;
    let count = 0;
    for (const el of els) {
      if (Math.abs(el.getBoundingClientRect().top - top0) < 12) count++;
      else break;
    }
    return Math.max(1, count);
  }

  function handleBack() {
    if (loadingOverlay.classList.contains("open")) {
      state.detailRequest = null;
      setBusy(false);
      return true;
    }
    if (exitModal.classList.contains("open")) {
      closeExitDialog();
      return true;
    }
    if (tvAddonModal.classList.contains("open")) {
      closeTvAddonModal();
      return true;
    }
    if (tvProvidersModal.classList.contains("open")) {
      closeTvProvidersModal();
      return true;
    }
    if (tvOnboardingModal.classList.contains("open")) {
      if (tvObState.step > 1) {
        tvObState.step--;
        tvObState.error = "";
        renderTvOnboarding();
        focusTvOnboardingPrimary();
        applyFocus();
        return true;
      }
      if (tvObState.allowCancel) {
        closeTvOnboarding();
        return true;
      }
      openExitDialog();
      return true;
    }
    if (detailModal.classList.contains("open")) {
      if (titleInfoView) closeTitleInfo();
      else if (state.personView) closePerson();
      else closeDetail();
      return true;
    }
    if (state.tab === "buscar" && state.focus.zone === "grid") {
      state.focus.zone = "search-kb";
      applyFocus();
      return true;
    }
    if (state.tab !== "inicio") {
      switchTab("inicio");
      return true;
    }
    openExitDialog();
    return true;
  }

  function handleKey(key) {
    if (loadingOverlay.classList.contains("open") && key !== "Back" && key !== "Escape") {
      return;
    }
    const f = state.focus;

    if (key === "SearchSubmit") {
      runSearch();
      return;
    }
    if (key === "Search") {
      if (state.tab === "buscar" && window.AndroidTV && typeof window.AndroidTV.startVoiceSearch === "function") {
        window.AndroidTV.startVoiceSearch();
      } else {
        switchTab("buscar");
      }
      return;
    }
    if (key === "MediaPlayPause" || key === "MediaPlay") {
      if (state.tab === "inicio" && state.spotlightCard && !isAnyModalOpen()) {
        playFromCard(state.spotlightCard);
      }
      return;
    }
    if (key === "Escape" || key === "Back") {
      handleBack();
      return;
    }
    if (key === "Enter") {
      if (f.zone === "modal" && !getModalFocusables().includes(currentFocusedEl)) applyFocus();
      if (currentFocusedEl && currentFocusedEl.isConnected) currentFocusedEl.click();
      return;
    }

    if (f.zone === "addon") {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) {
        const ref = { val: tvAddonState.focusIdx };
        moveLinearOverlayFocus(tvAddonModal, ref, key);
        tvAddonState.focusIdx = ref.val;
      }
      return;
    }

    if (f.zone === "providers") {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) {
        const ref = { val: tvProvState.focusIdx };
        moveLinearOverlayFocus(tvProvidersModal, ref, key);
        tvProvState.focusIdx = ref.val;
      }
      return;
    }

    if (f.zone === "onboarding") {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) {
        const ref = { val: tvObState.focusIdx };
        moveLinearOverlayFocus(tvOnboardingModal, ref, key);
        tvObState.focusIdx = ref.val;
      }
      return;
    }

    if (f.zone === "exit") {
      if (key === "ArrowLeft") f.exitIdx = 0;
      else if (key === "ArrowRight") f.exitIdx = 1;
      applyFocus();
      return;
    }

    if (f.zone === "modal") {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) {
        if (titleInfoView) moveTitleInfoFocus(key);
        else moveModalFocus(key);
      }
      return;
    }

    if (f.zone === "rail") {
      const els = getRailButtons();
      if (key === "ArrowDown") f.railIdx = Math.min(els.length - 1, f.railIdx + 1);
      else if (key === "ArrowUp") f.railIdx = Math.max(0, f.railIdx - 1);
      else if (key === "ArrowRight") {
        f.zone =
          state.tab === "inicio"
            ? f.returnZone === "rows"
              ? "rows"
              : "hero"
            : state.tab === "buscar"
              ? "search-kb"
              : "grid";
      }
      applyFocus();
      return;
    }

    if (f.zone === "search-kb") {
      const curRow = KB_ROWS[f.kbRow] || KB_ROWS[2];
      if (key === "ArrowRight") {
        if (f.kbCol < curRow.length - 1) {
          f.kbCol += 1;
        } else if (getGridItems().length > 0) {
          f.zone = "grid";
          f.gridIdx = 0;
        }
      } else if (key === "ArrowLeft") {
        if (f.kbCol > 0) {
          f.kbCol -= 1;
        } else {
          enterRail();
        }
      } else if (key === "ArrowDown") {
        if (f.kbRow < KB_ROWS.length - 1) {
          const nextRow = KB_ROWS[f.kbRow + 1];
          f.kbCol = Math.min(nextRow.length - 1, Math.round((f.kbCol / Math.max(1, curRow.length - 1)) * (nextRow.length - 1)));
          f.kbRow += 1;
        }
      } else if (key === "ArrowUp") {
        if (f.kbRow > 0) {
          const prevRow = KB_ROWS[f.kbRow - 1];
          f.kbCol = Math.min(prevRow.length - 1, Math.round((f.kbCol / Math.max(1, curRow.length - 1)) * (prevRow.length - 1)));
          f.kbRow -= 1;
        }
      }
      applyFocus();
      return;
    }

    if (f.zone === "hero") {
      const els = Array.from(appContent.querySelectorAll(".hero-actions [data-focusable='true']"));
      if (key === "ArrowRight") f.heroIdx = Math.min(els.length - 1, f.heroIdx + 1);
      else if (key === "ArrowLeft") {
        if (f.heroIdx > 0) f.heroIdx -= 1;
        else {
          enterRail();
        }
      } else if (key === "ArrowDown") {
        if (getRowTracks().length > 0) {
          f.zone = "rows";
          f.rowIdx = 0;
        }
      }
      applyFocus();
      return;
    }

    if (f.zone === "rows") {
      const tracks = getRowTracks();
      if (!tracks.length) return;
      const track = tracks[f.rowIdx];
      const keyName = track.dataset.track || String(f.rowIdx);
      const cards = Array.from(track.querySelectorAll("[data-focusable='true']"));
      const curCol = f.rowColMemory[keyName] || 0;

      if (key === "ArrowRight") {
        f.rowColMemory[keyName] = Math.min(cards.length - 1, curCol + 1);
      } else if (key === "ArrowLeft") {
        if (curCol > 0) f.rowColMemory[keyName] = curCol - 1;
        else {
          enterRail();
        }
      } else if (key === "ArrowDown") {
        f.rowIdx = Math.min(tracks.length - 1, f.rowIdx + 1);
      } else if (key === "ArrowUp") {
        if (f.rowIdx > 0) f.rowIdx -= 1;
        else {
          f.zone = "hero";
          if (state.heroItems[state.heroIndex]) {
            spotlightCard(state.heroItems[state.heroIndex], 650);
          }
        }
      }
      applyFocus();
      return;
    }

    if (f.zone === "grid") {
      const els = getGridItems();
      const cols = estimateGridColumns(els);
      if (key === "ArrowRight") {
        if (f.gridIdx % cols < cols - 1 && f.gridIdx + 1 < els.length) f.gridIdx += 1;
      } else if (key === "ArrowLeft") {
        if (f.gridIdx % cols === 0) {
          if (state.tab === "buscar") {
            f.zone = "search-kb";
          } else {
            enterRail();
          }
        } else {
          f.gridIdx = Math.max(0, f.gridIdx - 1);
        }
      } else if (key === "ArrowDown") {
        f.gridIdx = Math.min(els.length - 1, f.gridIdx + cols);
      } else if (key === "ArrowUp") {
        if (f.gridIdx - cols >= 0) f.gridIdx -= cols;
      }
      applyFocus();
    }
  }

  /* ===================== Wiring ===================== */
  tvRail.querySelectorAll("[data-action='tab']").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  function startTvWatchPartyFromDetail(detail) {
    if (!detail) return;
    previewEngine.stop();
    const saved = getProgress(detail.id);
    const resumeMs = saved && !saved.completed && saved.positionMs > 5000 ? saved.positionMs : 0;
    const baseUrlHls = detail.baseUrlHls || API.getBaseUrlHls();
    const payload = {
      itemId: String(detail.id),
      title: detail.title,
      subtitle: detail.brand || detail.category || "",
      artworkUrl: detail.backdropUrl || detail.posterUrl || "",
      mediaType: detail.mediaType === "audio" ? "audio" : "video",
      isLive: Boolean(detail.isLive),
      resumePositionMs: resumeMs,
      trailerAssetId: detail.trailerAssetId || "",
      rankedPlayback: !state.kidsMode,
      commentsEnabled: canShowTitleComments(detail),
      watchParty: {
        mode: "create",
        name: window.RTVC_WATCH_PARTY?.getSavedName?.("tv") || "TV Sala",
        serverUrl: window.RTVC_WATCH_PARTY?.getServerUrl?.() || ""
      }
    };
    if (detail.streamUrl) {
      payload.streamUrl = detail.streamUrl;
    } else if (detail.mediaType === "video" && detail.videoAssetId) {
      payload.assetId = detail.videoAssetId;
      payload.baseUrlHls = baseUrlHls;
    } else if (detail.seasons && detail.seasons.length > 0) {
      const playlist = detail.seasons.flatMap((season, index) => season.episodes.map((ep) => ({
        episodeId: String(ep.episodeId),
        title: detail.title,
        episodeTitle: ep.title,
        episodeNumber: String(ep.num),
        episodeSynopsis: ep.synopsis || "",
        seasonId: String(index),
        seasonTitle: season.title,
        subtitle: [season.title, ep.title].filter(Boolean).join(" · "),
        artworkUrl: ep.artworkUrl || detail.backdropUrl || "",
        videoNodeId: String(ep.videoNodeId || ep.episodeId),
        assetId: ep.assetId || "",
        streamUrl: ep.streamUrl || "",
        duration: ep.duration || ""
      })));
      if (!playlist.length) {
        showToast("No hay episodios disponibles para compartir.");
        return;
      }
      payload.playlist = playlist;
      payload.playlistIndex = 0;
      payload.baseUrlHls = baseUrlHls;
    } else if (detail.audios && detail.audios.length > 0) {
      payload.mediaType = "audio";
      payload.playlist = detail.audios.map((a) => ({
        episodeId: String(a.episodeId),
        title: detail.title,
        episodeTitle: a.title,
        subtitle: a.title,
        artworkUrl: a.artworkUrl || detail.posterUrl || "",
        streamUrl: a.streamUrl || "",
        duration: a.duration || ""
      }));
      payload.playlistIndex = 0;
    } else {
      showToast("Este título no tiene video disponible.");
      return;
    }
    callNativePlayer(payload);
  }

  async function joinTvWatchPartyByCode(rawCode) {
    const cleanCode = window.RTVC_WATCH_PARTY?.normalizeCode?.(rawCode) || "";
    if (!cleanCode || cleanCode.length < 4) {
      showToast("Código de sala inválido.");
      return;
    }
    setBusy(true, `Buscando sala ${cleanCode}…`);
    try {
      const info = await window.RTVC_WATCH_PARTY.inspectRoom(cleanCode);
      const rem = info?.state?.media;
      setBusy(false);
      if (!rem) {
        showToast("La sala existe, pero aún no tiene un título iniciado.");
        return;
      }
      const targetPos = window.RTVC_WATCH_PARTY.computeTargetPositionMs(info.state);
      callNativePlayer({
        itemId: rem.itemId || "party",
        title: rem.title || "Open RTV Colombia",
        subtitle: rem.subtitle || "",
        artworkUrl: rem.artworkUrl || "",
        mediaType: rem.mediaType || "video",
        isLive: Boolean(rem.isLive),
        streamUrl: rem.streamUrl || "",
        assetId: rem.assetId || "",
        videoNodeId: rem.videoNodeId || "",
        baseUrlHls: rem.baseUrlHls || API.getBaseUrlHls(),
        cmsBaseUrl: rem.cmsBaseUrl || "",
        episodeId: rem.episodeId || "",
        resumePositionMs: targetPos,
        watchParty: {
          mode: "join",
          code: cleanCode,
          name: window.RTVC_WATCH_PARTY?.getSavedName?.("tv") || "TV Sala",
          serverUrl: window.RTVC_WATCH_PARTY.getServerUrl()
        }
      });
    } catch (err) {
      setBusy(false);
      showToast(err?.message || "Sala no encontrada o expirada.");
    }
  }

  const railPartyBtn = document.getElementById("rail-party");
  if (railPartyBtn) {
    railPartyBtn.addEventListener("click", () => {
      if (window.AndroidTV?.openNativePartyCodeDialog) {
        window.AndroidTV.openNativePartyCodeDialog();
      } else {
        showToast("Función disponible en Open RTV Colombia TV.");
      }
    });
  }
  document.getElementById("rail-providers").addEventListener("click", () => {
    tvRail.classList.remove("expanded");
    openTvProvidersModal();
  });
  document.getElementById("rail-refresh").addEventListener("click", () => {
    tvRail.classList.remove("expanded");
    refreshCurrentTab({ silent: false });
  });
  document.getElementById("rail-kids").addEventListener("click", toggleKidsMode);
  document.getElementById("btn-exit-kids").addEventListener("click", toggleKidsMode);
  document.getElementById("rail-exit").addEventListener("click", openExitDialog);
  detailModal.addEventListener("click", (event) => {
    const button = event.target.closest("[data-focusable='true']");
    if (button && button !== currentFocusedEl && getModalFocusables().includes(button)) setFocusEl(button);
  }, true);
  document.getElementById("detail-close").addEventListener("click", closeDetail);
  document.getElementById("exit-cancel").addEventListener("click", closeExitDialog);
  document.getElementById("exit-confirm").addEventListener("click", () => {
    if (window.AndroidTV && typeof window.AndroidTV.exitApp === "function") {
      window.AndroidTV.exitApp();
    } else {
      closeExitDialog();
    }
  });

  window.RTVC_TV = {
    onKey: handleKey,
    onBack: handleBack,
    switchTab: switchTab,
    setSearchQuery: setSearchQueryFromNative,
    onVoiceStatus: (msg) => {
      if (msg) showToast(msg);
      if (state.tab === "inicio" && state.spotlightCard && !isAnyModalOpen()) {
        previewEngine.resumeAfterLifecycle();
      }
    },
    onPlaybackResult: onPlaybackResult,
    onAddonDeepLink: handleTvAddonDeepLink,
    onPartyCodeEntered: joinTvWatchPartyByCode,
    onPartyDeepLink: joinTvWatchPartyByCode,
    onManualProviderUrl: handleTvManualProviderUrl,
    onAppResume: onAppResume,
    releaseBackgroundPreview: () => {
      if (!isDetailPreviewVisible()) previewEngine.stop();
    },
    refreshNow: () => refreshCurrentTab({ silent: false }),
    pausePreview: () => previewEngine.pauseForLifecycle(),
    resumePreview: () => previewEngine.resumeAfterLifecycle()
  };

  // Boot
  if (!API.getActiveProvider()) {
    updateRailUI();
    openTvOnboarding();
  } else {
    loadAndRenderCurrentTab();
  }
})();
