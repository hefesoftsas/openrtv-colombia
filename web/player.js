(() => {
  const api = window.RTVC_API;
  const community = window.RTVC_COMMUNITY;
  const device = window.RTVC_DEVICE;
  const basePath = window.RTVC_WEB_CONFIG.basePath || "/";
  const dialog = document.createElement("dialog");
  dialog.className = "web-watch";
  dialog.setAttribute("aria-labelledby", "web-watch-title");
  dialog.innerHTML = `
    <header class="web-watch-header">
      <button type="button" class="web-quiet" data-close autofocus>← Volver</button>
      <img src="${basePath}assets/openrtv-icon.svg" alt="" width="32" height="32">
    </header>
    <div class="web-watch-grid">
      <main class="web-screen">
        <div class="web-stage">
          <div class="web-media"></div>
          <div class="web-loading" hidden><span class="web-spinner" aria-hidden="true"></span>
            <span role="status"></span><button type="button" class="web-primary" data-retry hidden>Reintentar</button>
          </div>
        </div>
        <section class="web-up-next" aria-labelledby="web-next-heading" hidden>
          <div class="web-next-artwork" hidden></div>
          <div>
            <h2 id="web-next-heading">Siguiente capítulo</h2>
            <p class="web-next-title"></p>
            <p class="web-next-status"></p>
            <div class="web-watch-tools">
              <button type="button" class="web-primary" data-play-next>Reproducir ahora</button>
              <button type="button" class="web-quiet" data-cancel-next>Cancelar</button>
            </div>
          </div>
        </section>
        <div class="web-watch-tools web-transport" role="group" aria-label="Controles de reproducción">
          <button type="button" class="web-quiet" data-seek="-10" hidden aria-label="Retroceder 10 segundos">−10 s</button>
          <button type="button" class="web-quiet" data-toggle-play disabled>Reproducir</button>
          <button type="button" class="web-quiet" data-seek="10" hidden aria-label="Adelantar 10 segundos">+10 s</button>
          <button type="button" class="web-quiet" data-fullscreen hidden>Pantalla completa</button>
          <button type="button" class="web-quiet" data-next>Siguiente</button>
        </div>
        <div class="web-watch-info">
          <div class="web-watch-copy">
            <h1 id="web-watch-title"></h1>
            <p class="web-watch-meta"></p>
          </div>
          <button type="button" class="web-quiet" data-comments aria-expanded="false" aria-controls="web-discussion">Comentarios</button>
        </div>
        <div class="web-watch-tools web-track-tools">
          <label class="web-select" data-episodes>Capítulos <select></select></label>
          <label class="web-select" data-captions hidden>Subtítulos <select></select></label>
        </div>
        <details class="web-extra-tools">
          <summary>Más controles</summary>
          <div class="web-watch-tools">
            <button type="button" class="web-quiet" data-restart>Desde el inicio</button>
            <button type="button" class="web-quiet" data-trailer hidden>Ver tráiler</button>
            <button type="button" class="web-quiet" data-floating hidden>Ventana flotante</button>
            <button type="button" class="web-quiet" data-remote hidden>Enviar a TV</button>
          </div>
        </details>
        <p class="web-device-status" role="status"></p>
        <details class="web-synopsis"><summary>Descripción</summary><p></p></details>
        <details class="web-cast" hidden>
          <summary>Reparto y dirección</summary>
          <ul></ul>
          <button type="button" class="web-quiet" data-full-info>Ver ficha completa</button>
        </details>
      </main>
      <aside id="web-discussion" class="web-discussion" aria-label="Comentarios" hidden></aside>
    </div>`;
  document.body.append(dialog);
  const find = (selector) => dialog.querySelector(selector);
  const screen = find(".web-screen");
  const panel = find(".web-discussion");
  const stage = find(".web-stage");
  const status = find(".web-loading");
  const stageLabel = status.querySelector("[role=status]");
  const retry = find("[data-retry]");
  const goBack = find("[data-close]");
  const comments = find("[data-comments]");
  const episodes = find("[data-episodes]");
  const episodeSelect = episodes.querySelector("select");
  const captions = find("[data-captions]");
  const captionSelect = captions.querySelector("select");
  const trailer = find("[data-trailer]");
  const restart = find("[data-restart]");
  const next = find("[data-next]");
  const synopsis = find(".web-synopsis");
  const cast = find(".web-cast");
  const upNext = find(".web-up-next");
  const seekButtons = Array.from(dialog.querySelectorAll("[data-seek]"));
  const deviceStatus = find(".web-device-status");
  const showDeviceStatus = (text) => { deviceStatus.textContent = text; };

  const compactDiscussion = matchMedia("(max-width: 939px), (max-height: 519px)");
  const fullscreen = find("[data-fullscreen]");
  const togglePlay = find("[data-toggle-play]");

  let content;
  let index;
  let media;
  let hls;
  let hlsScript;
  let generation = 0;
  let timeout;
  let returnFocus;
  let restarted = false;
  let progressBucket = 0;
  let watched = 0;
  let recorded = false;
  let viewInFlight = false;
  let lastPosition = null;
  let clearDeviceControls;
  let nextCountdown;

  const current = () => content.playlist?.[index] || content;
  const clock = (value) => Number.isFinite(value) ? Math.floor(value * 1000) : 0;
  const isTrailer = () => String(content.itemId).startsWith("trailer:");
  const canDiscuss = () => !content.isLive && !isTrailer() && !document.body.classList.contains("kids-mode") && community.canDiscuss(content.itemId);
  const streamUrl = (item) => api.safeMediaUrl(item.streamUrl);
  const report = () => {
    if (!content || !media || content.isLive || isTrailer()) return;
    window.RTVC_MOBILE?.onPlaybackResult({
      itemId: content.itemId, episodeId: current().episodeId, episodeTitle: current().episodeTitle || current().subtitle,
      positionMs: clock(media.currentTime), durationMs: clock(media.duration),
      completed: media.ended, restartedFromBeginning: restarted
    });
  };
  const message = (value, failed = false) => {
    clearTimeout(timeout);
    stageLabel.textContent = value;
    status.hidden = !value;
    status.classList.toggle("failed", failed);
    retry.hidden = !failed;
  };
  const waitForVideo = (request) => {
    message("Cargando " + content.title + "…");
    timeout = setTimeout(() => {
      if (request === generation) {
        media?.pause();
        message("La señal está tardando en responder.", true);
      }
    }, 20000);
  };
  const cancelNext = () => {
    clearInterval(nextCountdown);
    upNext.hidden = true;
  };
  const release = () => {
    cancelNext();
    clearDeviceControls?.();
    clearDeviceControls = null;
    showDeviceStatus("");
    seekButtons.forEach((button) => { button.hidden = true; });
    clearTimeout(timeout);
    hls?.destroy();
    hls = null;
    if (media) {
      media.pause();
      media.removeAttribute("src");
      media.load();
      media.remove();
      media = null;
    }
    captions.hidden = true;
    fullscreen.hidden = true;
    togglePlay.disabled = true;
  };

  function openDialog() {
    if (dialog.open) return;
    returnFocus = document.activeElement;
    window.RTVC_MOBILE?.releaseBackgroundPreview();
    dialog.showModal();
    document.body.classList.add("web-dialog-open");
  }
  function closeComments() {
    if (screen.hidden) {
      dialog.close();
      return;
    }
    panel.hidden = true;
    setDiscussionLayout();
    dialog.classList.remove("with-discussion");
    panel.replaceChildren();
    comments.setAttribute("aria-expanded", "false");
    if (!comments.hidden) comments.focus();
  }
  function setDiscussionLayout() {
    const sheet = !screen.hidden && !panel.hidden && compactDiscussion.matches;
    dialog.classList.toggle("discussion-sheet", sheet);
    screen.inert = sheet;
    find(".web-watch-header").inert = sheet;
  }
  compactDiscussion.addEventListener("change", () => {
    setDiscussionLayout();
    if (screen.inert && !panel.contains(document.activeElement)) panel.querySelector("h2")?.focus();
  });

  function showComments(title) {
    panel.hidden = false;
    dialog.classList.add("with-discussion");
    comments.setAttribute("aria-expanded", "true");
    setDiscussionLayout();
    community.discussion(panel, title, closeComments);
  }
  function openTitleComments(title) {
    openDialog();
    dialog.classList.add("discussion-only");
    screen.hidden = true;
    dialog.setAttribute("aria-label", "Comentarios de " + title.title);
    dialog.removeAttribute("aria-labelledby");
    showComments(title);
  }

  function seekBy(seconds) {
    if (!media || !content || content.isLive || !Number.isFinite(media.duration)) return;
    cancelNext();
    media.currentTime = Math.max(0, Math.min(media.duration, media.currentTime + seconds));
  }

  function offerNext() {
    const entry = content.playlist?.[index + 1];
    if (!entry) return;
    cancelNext();
    const art = upNext.querySelector(".web-next-artwork");
    const artwork = api.safeMediaUrl(entry.artworkUrl || content.artworkUrl);
    art.hidden = !artwork;
    art.replaceChildren();
    if (artwork) {
      const picture = new Image();
      picture.alt = "";
      picture.src = artwork;
      art.append(picture);
    }
    upNext.querySelector(".web-next-title").textContent = entry.episodeTitle || entry.subtitle || "";
    upNext.hidden = false;
    const status = upNext.querySelector(".web-next-status");
    if (!panel.hidden || document.hidden) {
      status.textContent = "";
      return;
    }
    const deadline = performance.now() + 8000;
    const tick = () => {
      const remaining = Math.ceil((deadline - performance.now()) / 1000);
      if (remaining > 0) status.textContent = "Reproducción en " + remaining + " s";
      else changeEpisode(index + 1);
    };
    tick();
    nextCountdown = setInterval(tick, 250);
  }

  function showCast() {
    const people = content.cast || [];
    cast.hidden = !people.length || isTrailer();
    cast.open = false;
    cast.querySelector("ul").replaceChildren(...people.map((person) => {
      const li = document.createElement("li");
      const photo = api.safeMediaUrl(person.photoUrl);
      if (photo) {
        const img = document.createElement("img");
        img.alt = "";
        img.loading = "lazy";
        img.src = photo;
        li.append(img);
      }
      const label = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = person.name;
      const role = document.createElement("small");
      role.textContent = person.role;
      label.append(name, role);
      li.append(label);
      return li;
    }));
  }

  function playerInfo() {
    const item = current();
    find("#web-watch-title").textContent = content.title;
    find(".web-watch-meta").textContent = [content.year, item.subtitle || content.subtitle].filter(Boolean).join(" · ");
    const text = item.episodeSynopsis || content.synopsis;
    synopsis.hidden = !text;
    synopsis.querySelector("p").textContent = text || "";
    synopsis.open = false;
    showCast();
    comments.hidden = !canDiscuss();
    restart.hidden = content.isLive;
    next.hidden = !content.playlist?.[index + 1];
    trailer.hidden = !content.trailerAssetId || isTrailer();
    episodes.hidden = !content.playlist?.length;
    episodeSelect.replaceChildren();
    if (content.playlist?.length) {
      let season;
      let options = episodeSelect;
      content.playlist.forEach((entry, number) => {
        if (entry.seasonTitle && season !== entry.seasonId) {
          season = entry.seasonId;
          options = document.createElement("optgroup");
          options.label = entry.seasonTitle;
          episodeSelect.append(options);
        }
        const name = [entry.episodeNumber, entry.episodeTitle].filter(Boolean).join(". ") || entry.subtitle;
        options.append(new Option(name || "Capítulo " + (number + 1), number));
      });
      episodeSelect.value = index;
    }
  }

  const hlsLibrary = () => {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (!hlsScript) {
      hlsScript = new Promise((resolve) => {
        const script = document.createElement("script");
        script.src = window.RTVC_WEB_CONFIG.hls || "/hls.light.min.js";
        script.onload = () => resolve(window.Hls);
        script.onerror = () => {
          hlsScript = null;
          script.remove();
          resolve(null);
        };
        document.head.append(script);
      });
    }
    return hlsScript;
  };
  const languageNames = new Intl.DisplayNames(["es"], { type: "language", fallback: "none" });
  function updateCaptions(target) {
    const streamHasSubtitles = Boolean(hls?.subtitleTracks.length);
    const tracks = streamHasSubtitles ? hls.subtitleTracks : Array.from(target.textTracks).filter(
      (track) => ["captions", "subtitles"].includes(track.kind)
    );
    const active = streamHasSubtitles ? hls.subtitleTrack : tracks.findIndex((track) => track.mode === "showing");
    captionSelect.replaceChildren(new Option("Desactivados", -1));
    tracks.forEach((track, idx) => {
      const lang = track.lang || track.language;
      let language;
      try { if (lang) language = languageNames.of(lang); } catch {}
      captionSelect.append(new Option(track.name || track.label || language || "Subtítulos " + (idx + 1), idx));
    });
    captionSelect.value = active;
    captions.hidden = !tracks.length;
    captionSelect.onchange = () => {
      const selected = Number(captionSelect.value);
      if (streamHasSubtitles) {
        hls.subtitleDisplay = selected >= 0;
        hls.subtitleTrack = selected;
      } else {
        tracks.forEach((track, idx) => { track.mode = idx === selected ? "showing" : "disabled"; });
      }
    };
  }

  async function load(positionMs = 0) {
    const request = ++generation;
    release();
    restarted = false;
    progressBucket = Math.floor(positionMs / 15000);
    lastPosition = null;
    const item = current();
    playerInfo();
    const target = document.createElement(content.mediaType === "audio" ? "audio" : "video");
    media = target;
    target.controls = true;
    target.playsInline = true;
    target.preload = "metadata";
    if (target.tagName === "VIDEO") {
      fullscreen.hidden = !((document.fullscreenEnabled && stage.requestFullscreen) || target.webkitEnterFullscreen);
    }
    const updatePlay = () => {
      if (media !== target) return;
      togglePlay.disabled = target.readyState === 0;
      togglePlay.textContent = target.paused ? "Reproducir" : "Pausar";
    };
    ["loadedmetadata", "play", "pause", "ended"].forEach((name) => target.addEventListener(name, updatePlay));
    const artwork = api.safeMediaUrl(item.artworkUrl || content.artworkUrl);
    target.poster = artwork;
    stage.style.backgroundImage = artwork ? `linear-gradient(#05081166, #050811d9), url(${JSON.stringify(artwork)})` : "";
    stage.classList.toggle("audio", target.tagName === "AUDIO");
    find(".web-media").append(target);
    const active = () => request === generation;
    const fail = () => { if (active()) message("No se pudo reproducir esta señal.", true); };
    const play = () => target.play().catch((error) => {
      if (active() && error.name === "NotAllowedError") message("");
    });
    waitForVideo(request);
    target.addEventListener("loadedmetadata", () => {
      if (!active()) return;
      if (!content.isLive && positionMs > 0) {
        const resume = positionMs / 1000;
        target.currentTime = Number.isFinite(target.duration) ? Math.min(resume, Math.max(0, target.duration - 1)) : resume;
      }
      updateCaptions(target);
      seekButtons.forEach((button) => { button.hidden = content.isLive || !Number.isFinite(target.duration); });
      clearDeviceControls?.();
      clearDeviceControls = device.mediaControls(target, {
        title: content.title, subtitle: item.subtitle || content.subtitle || "",
        artwork, isLive: content.isLive
      }, {
        floating: find("[data-floating]"), remote: find("[data-remote]"), status: showDeviceStatus,
        skip: seekBy, next: content.playlist?.[index + 1] && (() => changeEpisode(index + 1))
      });
    });
    target.addEventListener("playing", () => {
      if (!active()) return;
      synopsis.open = false;
      message("");
    });
    target.addEventListener("waiting", () => { if (active() && !target.paused) waitForVideo(request); });
    target.addEventListener("error", fail);
    target.addEventListener("pause", () => {
      if (!active()) return;
      lastPosition = null;
      if (target.currentTime > 0 && !target.ended && !synopsis.hidden) synopsis.open = true;
      report();
      if (!status.classList.contains("failed") && target.readyState >= 2) message("");
    });
    target.addEventListener("seeked", () => { lastPosition = null; });
    target.addEventListener("ended", () => {
      if (!active()) return;
      report();
      offerNext();
    });
    target.addEventListener("timeupdate", () => {
      if (!active() || target.paused || target.seeking) return;
      const time = target.currentTime;
      const bucket = Math.floor(time / 15);
      if (bucket !== progressBucket) {
        progressBucket = bucket;
        report();
      }
      const delta = lastPosition === null ? 0 : time - lastPosition;
      lastPosition = time;
      if (delta > 0 && delta <= 1.5) watched += delta / Math.max(1, target.playbackRate);
      if (watched >= 30 && !recorded && !viewInFlight && content.rankedPlayback && content.mediaType === "video") {
        viewInFlight = true;
        community.recordView(content.itemId).then(() => { if (active()) recorded = true; })
          .catch(() => { if (active()) watched = 25; })
          .finally(() => { if (active()) viewInFlight = false; });
      }
    });
    target.textTracks?.addEventListener("addtrack", () => { if (active()) updateCaptions(target); });
    target.textTracks?.addEventListener("change", () => { if (active()) updateCaptions(target); });

    try {
      const asset = item.assetId || (item.videoNodeId && await api.getEpisodeAssetId(item.videoNodeId));
      if (!active()) return;
      const source = streamUrl(item) || (asset && api.safeMediaUrl(
        (content.baseUrlHls || api.getBaseUrlHls()).replace("[node:field_asset_id]", encodeURIComponent(asset))
      ));
      if (!source) return fail();
      const isHls = /\.m3u8(?:$|[?#])/i.test(source);
      if (isHls && !target.canPlayType("application/vnd.apple.mpegurl")) {
        const Hls = await hlsLibrary();
        if (!active()) return;
        if (!Hls?.isSupported()) return fail();
        hls = new Hls({ capLevelToPlayerSize: true });
        hls.on(Hls.Events.MANIFEST_PARSED, play);
        hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => updateCaptions(target));
        hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, () => updateCaptions(target));
        hls.on(Hls.Events.ERROR, (_, error) => { if (error.fatal) fail(); });
        hls.loadSource(source);
        hls.attachMedia(target);
      } else {
        target.src = source;
        play();
      }
    } catch {
      fail();
    }
  }

  function changeEpisode(number) {
    if (!content.playlist?.[number] || number === index) return;
    report();
    index = number;
    viewInFlight = false;
    load();
  }
  function playMedia(json) {
    const payload = JSON.parse(json);
    report();
    content = payload;
    index = payload.playlistIndex ?? 0;
    watched = 0;
    recorded = false;
    viewInFlight = false;
    openDialog();
    dialog.classList.remove("discussion-only");
    dialog.removeAttribute("aria-label");
    dialog.setAttribute("aria-labelledby", "web-watch-title");
    screen.hidden = false;
    closeComments();
    goBack.focus();
    load(payload.resumePositionMs);
  }

  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    report();
    generation++;
    release();
    content = null;
    panel.replaceChildren();
    panel.hidden = true;
    setDiscussionLayout();
    dialog.classList.remove("with-discussion", "discussion-only");
    document.body.classList.remove("web-dialog-open");
    if (returnFocus?.isConnected) returnFocus.focus();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !dialog.open && !document.getElementById("detail-modal")?.hidden) {
      window.RTVC_MOBILE?.handleBack();
    }
  });
  window.addEventListener("pagehide", report);
  dialog.addEventListener("cancel", (event) => {
    if (!panel.hidden && !screen.hidden) {
      event.preventDefault();
      closeComments();
    }
  });
  togglePlay.onclick = () => {
    if (!media) return;
    if (media.paused) media.play().catch(() => showDeviceStatus("No se pudo reanudar la reproducción."));
    else media.pause();
  };
  fullscreen.onclick = async () => {
    if (!media) return;
    try {
      if (document.fullscreenElement === stage) await document.exitFullscreen();
      else if (document.fullscreenEnabled && stage.requestFullscreen) await stage.requestFullscreen();
      else media.webkitEnterFullscreen?.();
    } catch {
      showDeviceStatus("No se pudo abrir la pantalla completa.");
    }
  };
  document.addEventListener("fullscreenchange", () => {
    fullscreen.textContent = document.fullscreenElement === stage ? "Salir de pantalla completa" : "Pantalla completa";
  });
  goBack.onclick = () => dialog.close();
  retry.onclick = () => {
    viewInFlight = false;
    load(clock(media?.currentTime) || content.resumePositionMs);
  };
  seekButtons.forEach((button) => { button.onclick = () => seekBy(Number(button.dataset.seek)); });
  find("[data-play-next]").onclick = () => changeEpisode(index + 1);
  find("[data-cancel-next]").onclick = () => {
    cancelNext();
    next.focus();
  };
  find("[data-full-info]").onclick = () => {
    const id = content.itemId;
    dialog.close();
    window.RTVC_MOBILE?.openTitle(id);
  };
  restart.onclick = () => {
    if (!media) return;
    cancelNext();
    restarted = true;
    media.currentTime = 0;
    report();
    media.play().catch(() => {});
  };
  next.onclick = () => changeEpisode(index + 1);
  episodeSelect.onchange = () => changeEpisode(Number(episodeSelect.value));
  comments.onclick = () => panel.hidden
    ? showComments({ id: content.itemId, title: content.title }) : closeComments();
  trailer.onclick = () => playMedia(JSON.stringify({
    ...content, itemId: "trailer:" + content.itemId, title: "Tráiler — " + content.title, assetId: content.trailerAssetId,
    playlist: null, resumePositionMs: 0, rankedPlayback: false, synopsis: ""
  }));

  window.RTVC_WEB = {
    ...community,
    playMedia,
    openTitleComments,
    async shareTitle(title, text, id) {
      const url = new URL(basePath, location.href);
      if (/^[1-9][0-9]{0,8}$/.test(id)) {
        if (basePath === "/") url.pathname = "/titulo/" + id;
        else url.searchParams.set("titulo", id);
      }
      try {
        if (navigator.share) await navigator.share({ title, text, url: url.href });
        else {
          await navigator.clipboard.writeText(url.href);
          window.RTVC_MOBILE?.onVoiceStatus("Enlace copiado");
        }
      } catch (error) {
        if (error.name !== "AbortError") window.RTVC_MOBILE?.onVoiceStatus("No se pudo compartir el enlace.");
      }
    }
  };
  window.addEventListener("DOMContentLoaded", () => {
    const id = location.pathname.match(/^\/titulo\/([1-9][0-9]{0,8})$/)?.[1] || new URLSearchParams(location.search).get("titulo");
    if (id && !window.RTVC_WEB_CONFIG.offline) window.RTVC_MOBILE?.openTitle(id);
  });
})();
