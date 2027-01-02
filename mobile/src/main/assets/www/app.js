(() => {
  "use strict";

  const API = window.RTVC_API;
  const web = window.RTVC_WEB_CONFIG;
  const webDownloads = window.RTVC_OFFLINE;
  const downloadBridge = webDownloads || window.AndroidMobile;
  const artwork = web?.artwork || JSON.parse(document.querySelector('meta[name="rtvc-artwork"]')?.content || "{}");
  const webArtwork = web?.backendOrigin ? Object.fromEntries(Object.entries(artwork).map(
    ([source, path]) => [source, new URL(path, web.backendOrigin).href]
  )) : artwork;
  let HlsLib = window.Hls || null;
  let hlsLoadPromise = null;
  function loadHlsLib() {
    if (HlsLib) return Promise.resolve(HlsLib);
    if (window.Hls) {
      HlsLib = window.Hls;
      return Promise.resolve(HlsLib);
    }
    if (hlsLoadPromise) return hlsLoadPromise;
    hlsLoadPromise = new Promise((resolve) => {
      const s = document.createElement("script");
      s.src = web?.hls || "hls.light.min.js";
      s.async = true;
      s.onload = () => {
        HlsLib = window.Hls || null;
        resolve(HlsLib);
      };
      s.onerror = () => {
        hlsLoadPromise = null;
        s.remove();
        resolve(null);
      };
      document.head.appendChild(s);
    });
    return hlsLoadPromise;
  }

  const STORAGE = {
    myList: "rtvc_mylist_v1",
    progress: "rtvc_progress_v1",
    kids: "rtvc_kids_mode_v1",
    heroRecent: "rtvc_mob_hero_recent_v1",
    heroRecentKids: "rtvc_mob_hero_recent_kids_v1",
    recentSearches: "rtvc_recent_searches_v1",
    previewMuted: "rtvc_preview_muted_m1",
    reactions: "rtvc_reactions_v1",
    pendingReactions: "rtvc_pending_reactions_v1"
  };

  const REFRESH_MS = {
    catalog: 15 * 60 * 1000,
    live: 3 * 60 * 1000,
    resume: 5 * 60 * 1000
  };

  const EXPLORE_CHIPS = [
    { key: "peliculas", label: "Películas", subtitle: "Cine colombiano y latinoamericano" },
    { key: "series", label: "Series", subtitle: "Ficción, historia y cultura nacional" },
    { key: "documentales", label: "Documentales", subtitle: "Memoria viva y relatos reales" },
    { key: "infantil", label: "Infantil", subtitle: "Contenido para niñas y niños" },
    { key: "podcast", label: "Pódcast", subtitle: "Series sonoras, radionovelas y entrevistas" }
  ];

  const ICONS = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12.5-7.5z"/></svg>',
    preview: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path fill="currentColor" stroke="none" d="M10 8.5v7l6-3.5z"/></svg>',
    stop: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
    comment: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 4H3v13h5l4 4v-4h9zM7 9h10M7 13h7"/></svg>',
    friends: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 5H5v14h14v-8M13 5h6v6m0-6-8 8"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>',
    mute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M23 9l-6 6M17 9l6 6"/></svg>',
    sound: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a9.5 9.5 0 0 1 0 14"/></svg>',
    mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    clear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M18 6L6 18M6 6l12 12"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M15 18l-6-6 6-6"/></svg>',
    chevronLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M15 18l-6-6 6-6"/></svg>',
    chevronRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M9 18l6-6-6-6"/></svg>',
    sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="9" cy="6" r="2.2" fill="currentColor"/><circle cx="15" cy="12" r="2.2" fill="currentColor"/><circle cx="10" cy="18" r="2.2" fill="currentColor"/></svg>',
    thumbUp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.3a2 2 0 0 0 2-1.7l1.4-9a2 2 0 0 0-2-2.3H14zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>',
    thumbDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.7a2 2 0 0 0-2 1.7l-1.4 9A2 2 0 0 0 4.3 15H10zM17 2h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3"/></svg>'
  };

  function readJSON(k, fb) {
    try {
      const v = localStorage.getItem(k);
      return v ? JSON.parse(v) : fb;
    } catch (_) {
      return fb;
    }
  }
  function writeJSON(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (_) {}
  }
  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function formatMs(ms) {
    const t = Math.max(0, Math.floor((ms || 0) / 1000));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = t % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  function initials(name) {
    return String(name || "")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] || "")
      .join("")
      .toUpperCase() || "?";
  }

  const reactionFmt = new Intl.NumberFormat("es-CO", { notation: "compact", maximumFractionDigits: 1 });
  const pendingReactions = readJSON(STORAGE.pendingReactions, {});
  const reactionRequests = new Map();

  const state = {
    tab: "inicio",
    exploreCategory: "peliculas",
    kidsMode: Boolean(readJSON(STORAGE.kids, false)),
    myList: readJSON(STORAGE.myList, []),
    progress: readJSON(STORAGE.progress, {}),
    reactions: readJSON(STORAGE.reactions, {}),
    recentSearches: readJSON(STORAGE.recentSearches, []),
    previewMuted: Boolean(readJSON(STORAGE.previewMuted, true)),
    heroItems: [],
    heroPool: [],
    heroPoolCursor: 0,
    heroBatchMode: null,
    lastCatalogSig: "",
    manualHeroPreview: false,
    heroIndex: 0,
    currentRows: [],
    liveChannels: [],
    categoryCache: {},
    searchQuery: "",
    searchResults: [],
    searchLoading: false,
    searchToken: 0,
    detailOpen: false,
    detailData: null,
    detailSeasonIdx: 0,
    detailSubview: "detail", // "detail" | "info" | "person"
    personCache: {},
    activePlayContext: null,
    lastRefreshAt: 0,
    lastLiveRefreshAt: 0,
    renderedRankings: null,
    cardRegistry: new Map(),
    downloads: { totalBytes: 0, limitBytes: (webDownloads ? 12 : 5) * 1024 * 1024 * 1024, freeDeviceBytes: 0, limitReached: false, items: [] },
    downloadsById: new Map(),
    downloadsSeriesKey: null,
    dlLimitOpen: false,
    dlLimitDraftGb: 5,
    partyJoinOpen: false,
    homeSectionView: null,
    lastHomeData: null,
    isOnline: window.AndroidMobile?.isOnline ? Boolean(window.AndroidMobile.isOnline()) : !web?.offline && navigator.onLine !== false
  };

  function formatBytes(bytes) {
    const b = Math.max(0, Number(bytes) || 0);
    if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
    if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function makeDownloadId(itemId, episodeId) {
    const a = String(itemId || "").trim();
    const b = String(episodeId || "").trim();
    if (!a && !b) return "";
    return b ? `ep_${a}_${b}` : `item_${a}`;
  }

  function getDownloadEntry(itemId, episodeId) {
    const id = webDownloads ? webDownloads.downloadId(itemId, episodeId) : makeDownloadId(itemId, episodeId);
    return state.downloadsById.get(id) || null;
  }

  const DL_MIN_GB = 0.5;
  const DL_MAX_GB = 12;

  function clampLimitGb(gb) {
    const n = Number(gb);
    if (!Number.isFinite(n) || n <= 0 || n > DL_MAX_GB) return DL_MAX_GB;
    return Math.max(DL_MIN_GB, n);
  }

  function formatLimitBytes(bytes) {
    const b = Number(bytes) || 0;
    const clamped = (b <= 0 || b > DL_MAX_GB * 1024 * 1024 * 1024)
      ? DL_MAX_GB * 1024 * 1024 * 1024
      : Math.max(DL_MIN_GB * 1024 * 1024 * 1024, b);
    if (clamped >= 1024 * 1024 * 1024) return `${Number((clamped / (1024 * 1024 * 1024)).toFixed(1))} GB`;
    return `${Math.round(clamped / (1024 * 1024))} MB`;
  }

  const prevDlStates = new Map();
  let dlToastBar = null;
  let dlToastDismissed = false;
  let dlToastEvent = null;
  let dlToastEventTimer = null;

  function ensureDlToastBar() {
    if (dlToastBar || !webDownloads) return dlToastBar;
    dlToastBar = document.createElement("aside");
    dlToastBar.id = "web-dl-toast-bar";
    dlToastBar.className = "web-dl-toast-bar";
    dlToastBar.setAttribute("role", "status");
    dlToastBar.setAttribute("aria-live", "polite");
    dlToastBar.hidden = true;
    document.body.appendChild(dlToastBar);
    return dlToastBar;
  }

  function renderDownloadProgressBar() {
    if (!webDownloads) return;
    const bar = ensureDlToastBar();
    if (!bar) return;
    const items = state.downloads.items || [];
    const activeItems = items.filter((it) => it && (it.state === "downloading" || it.state === "queued" || it.state === "preparing"));
    if (activeItems.length && dlToastDismissed && !dlToastEvent) {
      bar.hidden = true;
      return;
    }
    if (!activeItems.length && !dlToastEvent) {
      bar.hidden = true;
      return;
    }
    if (state.tab === "descargas" && !dlToastEvent) {
      bar.hidden = true;
      return;
    }

    const canAskNotif = "Notification" in window && Notification.permission === "default";
    if (dlToastEvent) {
      const isErr = dlToastEvent.type === "failed";
      bar.dataset.dlToastKey = "";
      bar.hidden = false;
      bar.classList.toggle("is-error", isErr);
      bar.classList.toggle("is-done", !isErr);
      bar.innerHTML = `
        <div class="web-dl-toast-row">
          <div class="web-dl-toast-copy">
            <div class="web-dl-toast-title">${esc(isErr ? "Error en la descarga" : "Descarga completada")}</div>
            <div class="web-dl-toast-sub">${esc(dlToastEvent.label)}</div>
          </div>
          <button type="button" class="web-dl-toast-btn primary" data-dl-toast-open>Ver</button>
          <button type="button" class="web-dl-toast-close" data-dl-toast-close aria-label="Cerrar">${ICONS.clear}</button>
        </div>`;
      bar.querySelector("[data-dl-toast-open]")?.addEventListener("click", () => {
        dlToastEvent = null;
        clearTimeout(dlToastEventTimer);
        bar.hidden = true;
        switchTab("descargas");
      });
      bar.querySelector("[data-dl-toast-close]")?.addEventListener("click", () => {
        dlToastEvent = null;
        clearTimeout(dlToastEventTimer);
        bar.hidden = true;
      });
      return;
    }

    const current = activeItems.find((it) => it.state === "downloading") || activeItems[0];
    const pct = Math.max(0, Math.min(100, Number(current.percent) || 0));
    const title = current.episodeTitle || current.title || "Descarga";
    const meta = [
      current.state === "queued" ? "En cola" : `${pct}%`,
      current.bytesDownloaded ? formatBytes(current.bytesDownloaded) : "",
      activeItems.length > 1 ? `1 de ${activeItems.length}` : ""
    ].filter(Boolean).join(" · ");
    const toastKey = `active:${current.downloadId}:${Number(canAskNotif)}`;
    bar.hidden = false;
    bar.classList.remove("is-error", "is-done");
    if (bar.dataset.dlToastKey === toastKey) {
      const subEl = bar.querySelector("[data-dl-toast-sub]");
      const fillEl = bar.querySelector("[data-dl-toast-fill]");
      const titleEl = bar.querySelector("[data-dl-toast-title]");
      if (titleEl && titleEl.textContent !== title) titleEl.textContent = title;
      if (subEl && subEl.textContent !== meta) subEl.textContent = meta;
      if (fillEl) fillEl.style.width = `${pct}%`;
      return;
    }
    bar.dataset.dlToastKey = toastKey;
    bar.innerHTML = `
      <div class="web-dl-toast-row">
        <div class="web-dl-toast-copy">
          <div class="web-dl-toast-title" data-dl-toast-title>${esc(title)}</div>
          <div class="web-dl-toast-sub" data-dl-toast-sub>${esc(meta)}</div>
        </div>
        <button type="button" class="web-dl-toast-btn" data-dl-toast-pause="${esc(current.downloadId)}" aria-label="Pausar">${ICONS.pause}</button>
        <button type="button" class="web-dl-toast-btn primary" data-dl-toast-open>Ver</button>
        <button type="button" class="web-dl-toast-close" data-dl-toast-close aria-label="Ocultar">${ICONS.clear}</button>
      </div>
      <div class="web-dl-toast-track"><div class="web-dl-toast-fill" data-dl-toast-fill style="width:${pct}%"></div></div>
      ${canAskNotif ? `<div class="web-dl-toast-notif"><span>¿Mostrar progreso en notificaciones?</span><button type="button" data-dl-toast-notif>Activar avisos</button></div>` : ""}`;
    bar.querySelector("[data-dl-toast-pause]")?.addEventListener("click", (e) => {
      downloadBridge?.pauseDownload?.(e.currentTarget.dataset.dlToastPause);
    });
    bar.querySelector("[data-dl-toast-open]")?.addEventListener("click", () => {
      switchTab("descargas");
    });
    bar.querySelector("[data-dl-toast-close]")?.addEventListener("click", () => {
      dlToastDismissed = true;
      bar.hidden = true;
    });
    bar.querySelector("[data-dl-toast-notif]")?.addEventListener("click", async () => {
      await webDownloads?.requestNotificationPermission?.();
      renderDownloadProgressBar();
    });
  }

  function applyDownloadsSnapshot(data) {
    const items = Array.isArray(data?.items) ? data.items : [];
    const totalBytes = Number(data?.totalBytes) || 0;
    const minBytes = DL_MIN_GB * 1024 * 1024 * 1024;
    const maxBytes = DL_MAX_GB * 1024 * 1024 * 1024;
    const rawLimit = typeof data?.limitBytes === "number" ? data.limitBytes : (state.downloads.limitBytes ?? 5 * 1024 * 1024 * 1024);
    const limitBytes = (rawLimit <= 0 || rawLimit > maxBytes) ? maxBytes : Math.max(minBytes, rawLimit);
    const freeDeviceBytes = typeof data?.freeDeviceBytes === "number" ? Math.max(0, data.freeDeviceBytes) : (state.downloads.freeDeviceBytes || 0);
    const limitReached = totalBytes >= limitBytes;
    if (webDownloads) {
      let hadNewActive = false;
      for (const it of items) {
        if (!it?.downloadId) continue;
        const prev = prevDlStates.get(it.downloadId);
        if ((prev === "downloading" || prev === "queued" || prev === "preparing") && (it.state === "completed" || it.state === "failed")) {
          dlToastEvent = { type: it.state, label: it.episodeTitle || it.title || "Título" };
          dlToastDismissed = false;
          clearTimeout(dlToastEventTimer);
          dlToastEventTimer = setTimeout(() => {
            dlToastEvent = null;
            renderDownloadProgressBar();
          }, 5000);
        } else if (!prev && (it.state === "downloading" || it.state === "queued")) {
          hadNewActive = true;
        }
        prevDlStates.set(it.downloadId, it.state);
      }
      if (hadNewActive) dlToastDismissed = false;
    }
    state.downloads = { totalBytes, limitBytes, freeDeviceBytes, storageEstimated: data?.storageEstimated, limitReached, items };
    state.downloadsById = new Map(items.map((it) => [it.downloadId, it]));
    const count = items.length;
    document.querySelectorAll(".downloads-badge").forEach((el) => {
      el.textContent = String(count);
      el.classList.toggle("empty", count === 0);
    });
    if (state.tab === "descargas") {
      renderDownloads();
    } else if (state.detailOpen && state.detailData) {
      refreshDetailDownloadButtons();
    }
    if (state.dlLimitOpen) {
      updateDownloadLimitSummary();
    }
    window.dispatchEvent(new CustomEvent("openrtv:downloads-snapshot", { detail: state.downloads }));
    renderDownloadProgressBar();
  }

  function syncDownloadsFromNative() {
    if (webDownloads) return webDownloads.refresh();
    try {
      const raw = window.AndroidMobile?.getDownloadsJson?.();
      if (raw) applyDownloadsSnapshot(JSON.parse(raw));
    } catch (_) {}
  }

  function dlBtnVisual(entry, labelMode) {
    if (!entry) {
      return { cls: "", html: labelMode ? `${ICONS.download} Descargar` : ICONS.download, title: "Descargar en la app" };
    }
    if (entry.state === "completed") {
      return { cls: "dl-done", html: labelMode ? `${ICONS.check} Descargado` : ICONS.check, title: "Descargado en la app" };
    }
    if (entry.state === "failed") {
      return { cls: "dl-paused", html: labelMode ? `${ICONS.refresh} Reintentar` : ICONS.refresh, title: "Reintentar descarga" };
    }
    if (entry.state === "paused") {
      return { cls: "dl-paused", html: labelMode ? `${ICONS.download} Reanudar` : ICONS.download, title: "Reanudar descarga" };
    }
    const pct = Number(entry.percent) || 0;
    return { cls: "dl-active", html: labelMode ? `${ICONS.pause} ${pct}%` : `${pct}%`, title: "Pausar descarga" };
  }

  function refreshDetailDownloadButtons() {
    const detail = state.detailData;
    if (!detail) return;
    const mainBtn = detailContent.querySelector("[data-action='dl-main']");
    if (mainBtn) {
      const entry = getDownloadEntry(detail.id, "");
      const v = dlBtnVisual(entry, !webDownloads);
      mainBtn.className = `btn btn-ghost ${webDownloads ? "btn-icon" : ""} ${v.cls}`;
      mainBtn.innerHTML = v.html;
      mainBtn.setAttribute("aria-label", v.title);
      mainBtn.title = v.title;
    }
    detailContent.querySelectorAll("[data-action='dl-ep']").forEach((btn) => {
      const entry = getDownloadEntry(detail.id, btn.dataset.epId);
      const v = dlBtnVisual(entry, false);
      btn.className = `ep-dl-btn ${v.cls}`;
      btn.innerHTML = v.html;
      btn.setAttribute("aria-label", v.title);
    });
  }

  function handleDownloadToggle(payload) {
    const bridge = downloadBridge;
    if (!bridge?.downloadItem) {
      showToast("Las descargas solo están disponibles en la app Android.");
      return;
    }
    const entry = getDownloadEntry(payload.itemId, payload.episodeId);
    if (!entry) {
      if (state.downloads.limitReached) {
        showToast(`Límite de descargas alcanzado (${formatLimitBytes(state.downloads.limitBytes)}).`);
        openDownloadLimitModal();
        return;
      }
      const ok = bridge.downloadItem(JSON.stringify(payload));
      if (ok === false) {
        showToast(`Límite de descargas alcanzado (${formatLimitBytes(state.downloads.limitBytes)}).`);
        openDownloadLimitModal();
        return;
      }
      showToast("Descargando dentro de la app…");
      return;
    }
    if (entry.state === "downloading" || entry.state === "queued" || entry.state === "preparing") {
      bridge.pauseDownload(entry.downloadId);
      showToast("Descarga en pausa");
    } else if (entry.state === "failed") {
      const ok = bridge.resumeDownload(entry.downloadId);
      if (ok === false) {
        showToast(`Límite de descargas alcanzado (${formatLimitBytes(state.downloads.limitBytes)}).`);
        openDownloadLimitModal();
        return;
      }
      showToast("Reintentando descarga…");
    } else if (entry.state === "paused") {
      const ok = bridge.resumeDownload(entry.downloadId);
      if (ok === false) {
        showToast(`Límite de descargas alcanzado (${formatLimitBytes(state.downloads.limitBytes)}).`);
        openDownloadLimitModal();
        return;
      }
      showToast("Reanudando descarga…");
    } else if (entry.state === "completed") {
      bridge.removeDownload(entry.downloadId);
      showToast("Descarga eliminada de la app");
    }
  }

  // DOM refs
  const topbar = document.getElementById("mobile-topbar");
  const appContent = document.getElementById("app-content");
  const kidsBanner = document.getElementById("kids-banner");
  const offlineBanner = document.getElementById("offline-banner");
  const offlineGoDl = document.getElementById("offline-go-dl");
  const ptrIndicator = document.getElementById("ptr-indicator");
  const ptrText = document.getElementById("ptr-text");
  const detailModal = document.getElementById("detail-modal");
  const detailClose = document.getElementById("detail-close");
  const detailContent = document.getElementById("detail-content");
  const titleInfoContent = document.getElementById("title-info-content");
  const personContent = document.getElementById("person-content");
  const dlLimitModal = document.getElementById("dl-limit-modal");
  const dlLimitClose = document.getElementById("dl-limit-close");
  const dlLimitContent = document.getElementById("dl-limit-content");
  const providersModal = document.getElementById("providers-modal");
  const providersClose = document.getElementById("providers-close");
  const providersContent = document.getElementById("providers-content");
  const partyJoinModal = document.getElementById("party-join-modal");
  const partyJoinClose = document.getElementById("party-join-close");
  const partyJoinContent = document.getElementById("party-join-content");
  const addonInstallModal = document.getElementById("addon-install-modal");
  const addonInstallClose = document.getElementById("addon-install-close");
  const addonInstallContent = document.getElementById("addon-install-content");
  const onboardingOverlay = document.getElementById("onboarding-overlay");
  const onboardingCard = document.getElementById("onboarding-card");
  const loadingOverlay = document.getElementById("loading-overlay");
  const loadingLabel = document.getElementById("loading-label");
  const toastEl = document.getElementById("app-toast");

  let toastTimer = null;
  let heroRotateTimer = null;
  let lastHeroBackdrop = "";
  let heroOutTimer = null;
  let nativeReadySent = false;
  function notifyNativeReady() {
    if (nativeReadySent) return;
    nativeReadySent = true;
    requestAnimationFrame(() => {
      window.AndroidMobile?.notifyAppReady?.();
    });
  }
  let heroPreviewTimer = null;
  let previewMaxTimer = null;
  let heroObserver = null;
  let heroVisible = true;
  let heroHovered = false;
  let searchDebounce = null;
  let autoRefreshTimer = null;

  // ====== PREVIEW VIDEO ENGINE ======
  const previewEngine = {
    hls: null,
    videoEl: null,
    token: 0,
    startupTimer: null,
    activeHasAudio: false,
    lastCard: null,
    onState: null,
    stop(result = "idle") {
      this.token++;
      if (heroPreviewTimer) {
        clearTimeout(heroPreviewTimer);
        heroPreviewTimer = null;
      }
      if (previewMaxTimer) {
        clearTimeout(previewMaxTimer);
        previewMaxTimer = null;
      }
      if (this.startupTimer) {
        clearTimeout(this.startupTimer);
        this.startupTimer = null;
      }
      if (this.hls) {
        try { this.hls.destroy(); } catch (_) {}
        this.hls = null;
      }
      if (this.videoEl) {
        try {
          this.videoEl.muted = true;
          this.videoEl.onplaying = null;
          this.videoEl.ontimeupdate = null;
          this.videoEl.onloadedmetadata = null;
          this.videoEl.onerror = null;
          this.videoEl.onended = null;
          this.videoEl.pause();
          this.videoEl.removeAttribute("src");
          this.videoEl.load();
          this.videoEl.classList.remove("playing");
        } catch (_) {}
        this.videoEl = null;
      }
      this.activeHasAudio = false;
      const notify = this.onState;
      this.onState = null;
      notify?.(result);
    },
    pause() {
      if (this.videoEl) {
        try { this.videoEl.pause(); } catch (_) {}
      }
    },
    resume() {
      if (this.videoEl?.currentSrc && !document.hidden && heroVisible) {
        try {
          this.videoEl.muted = this.activeHasAudio ? state.previewMuted : true;
          this.videoEl.play().catch(() => {});
        } catch (_) {}
      }
    },
    _playWithFallback(videoEl, myToken, onFailure) {
      videoEl.muted = this.activeHasAudio ? state.previewMuted : true;
      Promise.resolve(videoEl.play()).catch((error) => {
        if (myToken !== this.token || (error && error.name === "AbortError")) return;
        if (videoEl.muted) {
          onFailure();
          return;
        }
        videoEl.muted = true;
        Promise.resolve(videoEl.play()).catch((retryError) => {
          if (myToken === this.token && (!retryError || retryError.name !== "AbortError")) onFailure();
        });
      });
    },
    async play(videoEl, card, delayMs = 900, options = {}) {
      this.stop();
      if (!videoEl || !card || card.mediaType === "audio" || card.isLive) return;
      this.lastCard = card;
      this.onState = options.onState;
      if (this.onState) this.videoEl = videoEl;
      this.onState?.("loading");
      const myToken = this.token;
      const canStart = () => videoEl.isConnected && !document.hidden && (!options.canStart || options.canStart());
      const start = async () => {
        if (myToken !== this.token) return;
        if (!canStart()) return this.stop();
        const src = options.directUrl ? {
          type: /\.m3u8(?:$|[?#])/i.test(options.directUrl) ? "hls" : "mp4",
          url: options.directUrl,
          hasAudio: false
        } : await API.getPreviewSource(card, {
          preferAudio: Boolean(options.preferAudio),
          promotionalOnly: Boolean(options.promotionalOnly)
        }).catch(() => null);
        if (myToken !== this.token) return;
        if (!canStart()) return this.stop();
        if (!src?.url) return this.stop("unavailable");
        this.videoEl = videoEl;
        this.activeHasAudio = Boolean(options.allowAudio !== false && src.hasAudio);
        videoEl.muted = this.activeHasAudio ? state.previewMuted : true;
        videoEl.playsInline = true;
        videoEl.preload = "auto";
        videoEl.classList.remove("playing");

        const playbackStart = Number(src.startSeconds) || 0;
        const maxMs = Math.min(16000, ((Number(src.maxSeconds) || 16) * 1000));
        const nativeHls = src.type === "hls" && Boolean(videoEl.canPlayType("application/vnd.apple.mpegurl"));
        let attemptedNative = false;
        let attemptedMp4 = false;
        let sourceActive = false;

        const markPlaying = () => {
          if (myToken !== this.token) return;
          if (this.startupTimer) {
            clearTimeout(this.startupTimer);
            this.startupTimer = null;
          }
          if (!videoEl.classList.contains("playing")) {
            videoEl.classList.add("playing");
            this.onState?.("playing");
            if (!previewMaxTimer) {
              previewMaxTimer = setTimeout(() => {
                if (myToken === this.token) this.stop();
              }, maxMs);
            }
          }
        };

        const seekStart = () => {
          if (playbackStart > 0 && videoEl.duration > playbackStart + 8) {
            try { videoEl.currentTime = playbackStart; } catch (_) {}
          }
        };

        const useAlternative = () => {
          if (myToken !== this.token) return;
          if (this.startupTimer) {
            clearTimeout(this.startupTimer);
            this.startupTimer = null;
          }
          if (this.hls) {
            const hls = this.hls;
            this.hls = null;
            sourceActive = false;
            try { hls.destroy(); } catch (_) {}
          }
          if (!attemptedNative && nativeHls) {
            attemptedNative = true;
            playDirect(src.url, true);
          } else if (!attemptedMp4 && src.fallbackMp4Url && src.fallbackMp4Url !== src.url) {
            attemptedMp4 = true;
            this.activeHasAudio = false;
            playDirect(src.fallbackMp4Url, false);
          } else {
            this.stop("unavailable");
          }
        };

        const watchStartup = () => {
          if (this.startupTimer) clearTimeout(this.startupTimer);
          if (this.onState || (!attemptedNative && nativeHls) || (!attemptedMp4 && src.fallbackMp4Url)) {
            this.startupTimer = setTimeout(useAlternative, 9500);
          }
        };

        const playDirect = (url, isHls) => {
          sourceActive = true;
          videoEl.preload = "auto";
          videoEl.loop = false;
          videoEl.onloadedmetadata = isHls || playbackStart > 0 ? seekStart : null;
          videoEl.onplaying = markPlaying;
          videoEl.ontimeupdate = () => {
            if (myToken !== this.token) return;
            if (!videoEl.paused && videoEl.currentTime > 0.05 && !videoEl.classList.contains("playing")) {
              markPlaying();
            }
          };
          videoEl.src = url;
          videoEl.load();
          watchStartup();
          this._playWithFallback(videoEl, myToken, useAlternative);
        };

        if (web) {
          videoEl.onended = () => {
            if (myToken === this.token) this.stop();
          };
        }
        videoEl.onplaying = markPlaying;
        videoEl.onerror = () => {
          if (sourceActive && videoEl.error) useAlternative();
        };

        try {
          if (src.type === "mp4") {
            attemptedMp4 = true;
            playDirect(src.url, false);
          } else if (web && nativeHls) {
            attemptedNative = true;
            playDirect(src.url, true);
          } else if (src.type === "hls") {
            const Hls = await loadHlsLib();
            if (myToken !== this.token || !videoEl.isConnected) return;
            if (Hls && Hls.isSupported()) {
              const hls = new Hls({
                capLevelToPlayerSize: true,
                startLevel: 0,
                autoLevelCapping: 1,
                startPosition: playbackStart > 0 ? playbackStart : -1,
                maxBufferLength: 4,
                maxMaxBufferLength: 6,
                maxBufferSize: 4 * 1024 * 1024,
                backBufferLength: 0,
                enableWorker: false
              });
              this.hls = hls;
              videoEl.ontimeupdate = () => {
                if (myToken !== this.token) return;
                if (!videoEl.paused && videoEl.currentTime > 0.05 && !videoEl.classList.contains("playing")) {
                  markPlaying();
                }
              };
              hls.on(Hls.Events.MEDIA_ATTACHED, () => {
                if (this.hls === hls && myToken === this.token) hls.loadSource(src.url);
              });
              hls.on(Hls.Events.MANIFEST_PARSED, () => {
                if (this.hls !== hls || myToken !== this.token) return;
                if (web) hls.autoLevelCapping = Math.min(1, hls.levels.length - 1);
                this._playWithFallback(videoEl, myToken, useAlternative);
              });
              hls.on(Hls.Events.ERROR, (_, data) => {
                if (this.hls === hls && data && data.fatal) useAlternative();
              });
              sourceActive = true;
              watchStartup();
              hls.attachMedia(videoEl);
            } else {
              useAlternative();
            }
          } else {
            attemptedMp4 = true;
            playDirect(src.url, false);
          }
        } catch (_) {
          useAlternative();
        }
      };
      if (delayMs > 0) heroPreviewTimer = setTimeout(start, delayMs);
      else void start();
    }
  };

  function showToast(msg) {
    if (!toastEl || !msg) return;
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }

  function setBusy(on, label) {
    if (loadingLabel && label) loadingLabel.textContent = label;
    if (loadingOverlay) loadingOverlay.hidden = !on;
  }

  function cardKey(card) {
    if (!card) return "";
    return `${card.mediaType || "video"}:${card.id || card.slug || card.title || ""}`;
  }

  function registerCard(card) {
    if (!card) return "";
    const k = cardKey(card);
    if (state.cardRegistry.has(k)) state.cardRegistry.delete(k);
    state.cardRegistry.set(k, card);
    while (state.cardRegistry.size > 250) {
      const oldest = state.cardRegistry.keys().next().value;
      state.cardRegistry.delete(oldest);
    }
    return k;
  }

  function isInMyList(card) {
    const k = cardKey(card);
    return state.myList.some((c) => cardKey(c) === k);
  }

  function toggleMyList(card) {
    if (!card) return false;
    const k = cardKey(card);
    const idx = state.myList.findIndex((c) => cardKey(c) === k);
    let added = false;
    if (idx >= 0) {
      state.myList.splice(idx, 1);
      showToast("Quitado de Mi Lista");
    } else {
      state.myList.unshift(Object.assign({}, card));
      added = true;
      showToast("Agregado a Mi Lista");
    }
    writeJSON(STORAGE.myList, state.myList.slice(0, 80));
    updateNavBadges();
  applyOfflineUiState(state.isOnline, { notify: false });
    return added;
  }

  function getProgress(id) {
    return state.progress[String(id)] || null;
  }

  function updateNavBadges() {
    const n = state.myList.length;
    document.querySelectorAll(".mylist-badge").forEach((el) => {
      el.textContent = String(n);
      el.classList.toggle("empty", n === 0);
    });
    document.body.classList.toggle("kids-mode", state.kidsMode);
    if (kidsBanner) kidsBanner.hidden = !state.kidsMode;
    document.querySelectorAll(".kids-label-text").forEach((el) => {
      el.textContent = state.kidsMode ? "Salir de Niños" : "Modo Niños";
    });
    document.querySelectorAll(".rail-btn[data-tab], .bnav-btn[data-tab]").forEach((btn) => {
      const t = btn.dataset.tab;
      const isExploreActive = t === "explorar" && ["explorar", "peliculas", "series", "documentales", "infantil"].includes(state.tab);
      const active = t === state.tab || isExploreActive;
      btn.classList.toggle("active", active);
      if (web) {
        if (active) btn.setAttribute("aria-current", "page");
        else btn.removeAttribute("aria-current");
      }
    });
  }

  // ====== NATIVE PLAYBACK BRIDGE ======
  function callNativePlayer(payload) {
    const bridge = window.RTVC_WEB || window.AndroidMobile;
    if (bridge && bridge.playMedia) {
      bridge.playMedia(JSON.stringify(payload));
    } else {
      showToast("Reproducción nativa solo disponible en la app Android.");
    }
  }

  function startWatchPartyFromDetail(detail) {
    if (!detail) return;
    const saved = getProgress(detail.id);
    const resumeMs = saved && !saved.completed && saved.positionMs > 5000 ? saved.positionMs : 0;
    const baseUrlHls = detail.baseUrlHls || API.getBaseUrlHls();
    const cmsBaseUrl = detail.cmsBaseUrl || API.getActiveCmsBaseUrl?.() || "";
    const meta = resolvePlayerMetadataSync(detail);
    const common = Object.assign({
      itemId: String(detail.id),
      title: detail.title,
      subtitle: detail.brand || detail.category || "",
      artworkUrl: detail.backdropUrl || detail.posterUrl || "",
      mediaType: detail.mediaType === "audio" ? "audio" : "video",
      isLive: Boolean(detail.isLive),
      resumePositionMs: resumeMs,
      trailerAssetId: detail.trailerAssetId || "",
      cmsBaseUrl,
      rankedPlayback: !state.kidsMode && Boolean(cmsBaseUrl),
      commentsEnabled: !state.kidsMode && Boolean(cmsBaseUrl) && /^[1-9]\d{0,8}$/.test(String(detail.id)),
      watchParty: {
        mode: "create",
        name: window.RTVC_WATCH_PARTY?.getSavedName?.() || "Invitado",
        serverUrl: window.RTVC_WATCH_PARTY?.getServerUrl?.() || ""
      }
    }, meta);

    if (detail.streamUrl) {
      common.streamUrl = detail.streamUrl;
    } else if (detail.mediaType === "video" && detail.videoAssetId) {
      common.assetId = detail.videoAssetId;
      common.baseUrlHls = baseUrlHls;
    } else if (detail.seasons && detail.seasons.length > 0) {
      const sIdx = state.detailData === detail ? state.detailSeasonIdx : 0;
      const playlist = detail.seasons.flatMap((s, si) => s.episodes.map((ep) => ({
        episodeId: String(ep.episodeId),
        title: detail.title,
        episodeTitle: ep.title,
        episodeNumber: String(ep.num),
        episodeSynopsis: ep.synopsis || "",
        seasonId: String(si),
        seasonTitle: s.title,
        subtitle: [s.title, ep.title].filter(Boolean).join(" · "),
        artworkUrl: ep.artworkUrl || detail.backdropUrl || detail.posterUrl || "",
        videoNodeId: String(ep.videoNodeId || ep.episodeId),
        assetId: ep.assetId || "",
        streamUrl: ep.streamUrl || "",
        duration: ep.duration || ""
      })));
      if (!playlist.length) {
        showToast("No hay episodios disponibles para compartir.");
        return;
      }
      common.playlist = playlist;
      common.playlistIndex = Math.max(0, playlist.findIndex((ep) => ep.seasonId === String(sIdx)));
      common.baseUrlHls = baseUrlHls;
    } else if (detail.audios && detail.audios.length > 0) {
      common.mediaType = "audio";
      common.playlist = detail.audios.map((a) => ({
        episodeId: String(a.episodeId),
        title: detail.title,
        episodeTitle: a.title,
        subtitle: a.title,
        artworkUrl: a.artworkUrl || detail.posterUrl || "",
        streamUrl: a.streamUrl || "",
        duration: a.duration || ""
      }));
      common.playlistIndex = 0;
    } else {
      showToast("Este título no tiene señal disponible para iniciar una sala.");
      return;
    }
    previewEngine.stop();
    if (window.RTVC_WEB?.startWatchParty) {
      window.RTVC_WEB.startWatchParty(common);
    } else {
      callNativePlayer(common);
    }
  }

  function openPartyJoinModal(prefillCode = "") {
    if (!partyJoinModal || !partyJoinContent) return;
    state.partyJoinOpen = true;
    const savedName = window.RTVC_WATCH_PARTY?.getSavedName?.() || "Invitado";
    partyJoinContent.innerHTML = `
      <div class="dl-limit-head">
        <h2>Ver con amigos</h2>
        <p class="dl-limit-sub">Únete a una sala existente con su código para ver sincronizado y hablar por voz (WebRTC).</p>
      </div>
      <div style="display:grid;gap:12px;margin-top:12px;">
        <label style="display:grid;gap:5px;font-size:0.85rem;color:var(--text-dim);">
          Tu nombre
          <input id="party-join-name" type="text" maxlength="28" value="${esc(savedName)}" placeholder="Invitado" style="width:100%;min-height:44px;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,0.16);background:#0c1420;color:#fff;font:inherit;" />
        </label>
        <label style="display:grid;gap:5px;font-size:0.85rem;color:var(--text-dim);">
          Código de sala (6 letras/números)
          <input id="party-join-code" type="text" maxlength="10" value="${esc(prefillCode)}" placeholder="K7M9P2" autocapitalize="characters" spellcheck="false" style="width:100%;min-height:46px;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,0.16);background:#0c1420;color:#fff;font:inherit;font-size:1.05rem;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;" />
        </label>
        <p id="party-join-error" style="margin:0;color:#ffb0be;font-size:0.85rem;" hidden></p>
        <button class="btn btn-primary" data-action="party-join-submit">Unirse a la sala</button>
      </div>`;
    partyJoinModal.hidden = false;
    document.body.classList.add("modal-open");
    setTimeout(() => document.getElementById(prefillCode ? "party-join-name" : "party-join-code")?.focus(), 40);
  }

  function closePartyJoinModal() {
    if (!partyJoinModal) return;
    state.partyJoinOpen = false;
    partyJoinModal.hidden = true;
    if (!state.detailOpen && !state.dlLimitOpen && !state.providersOpen && !pendingAddonState.open && !obState.open) {
      document.body.classList.remove("modal-open");
    }
  }

  async function submitPartyJoin() {
    const codeInput = document.getElementById("party-join-code");
    const nameInput = document.getElementById("party-join-name");
    const errEl = document.getElementById("party-join-error");
    const code = window.RTVC_WATCH_PARTY?.normalizeCode?.(codeInput?.value || "") || "";
    const name = String(nameInput?.value || "").trim() || window.RTVC_WATCH_PARTY?.getSavedName?.() || "Invitado";
    if (errEl) { errEl.textContent = ""; errEl.hidden = true; }
    if (!code || code.length < 4) {
      if (errEl) { errEl.textContent = "Ingresa un código válido de sala."; errEl.hidden = false; }
      return;
    }
    window.RTVC_WATCH_PARTY?.setSavedName?.(name);
    try {
      if (window.RTVC_WEB?.joinWatchParty) {
        closePartyJoinModal();
        await window.RTVC_WEB.joinWatchParty(code, name);
        return;
      }
      const info = await window.RTVC_WATCH_PARTY.inspectRoom(code);
      const rem = info?.state?.media;
      if (!rem) {
        if (errEl) {
          errEl.textContent = "La sala existe, pero el anfitrión aún no ha iniciado un título.";
          errEl.hidden = false;
        }
        return;
      }
      const targetPos = window.RTVC_WATCH_PARTY.computeTargetPositionMs(info.state);
      closePartyJoinModal();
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
          code,
          name,
          serverUrl: window.RTVC_WATCH_PARTY.getServerUrl()
        }
      });
    } catch (err) {
      if (errEl) {
        errEl.textContent = err?.message || "No se pudo conectar a la sala.";
        errEl.hidden = false;
      }
    }
  }

  function resolvePlayerMetadataSync(detail) {
    if (!detail || detail.mediaType === "audio") {
      return { imdbRating: "", year: "", awards: "", synopsis: "", cast: [] };
    }
    const enr = detail._enriched || {};
    const buildFallback = () => {
      const ts = detail.techSheet || {};
      const dirs = enr.directors?.length ? enr.directors : (ts.directors || []);
      const actors = enr.castNames?.length ? enr.castNames : (ts.cast || []);
      const seen = new Set();
      const out = [];
      const push = (n, role) => {
        const clean = String(n || "").trim();
        const k = clean.toLowerCase();
        if (!clean || seen.has(k)) return;
        seen.add(k);
        out.push({ name: clean, role, photoUrl: "", bio: "", fullBio: "", knownFor: "", source: "" });
      };
      dirs.slice(0, 2).forEach((n) => push(n, "Dirección"));
      actors.slice(0, 8).forEach((n) => push(n, "Elenco"));
      return out;
    };
    const people = enr.castPeople?.length ? enr.castPeople : buildFallback();
    const syn = detail.synopsis || "";
    return {
      imdbRating: enr.imdbRating || "",
      year: enr.year || detail.techSheet?.year || "",
      awards: enr.awards || "",
      synopsis: (syn.length < 40 && enr.wikiSummary) ? enr.wikiSummary : syn,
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

  function playTrailer(detail) {
    if (!detail || !detail.trailerAssetId) return;
    previewEngine.stop();
    callNativePlayer({
      itemId: "trailer:" + detail.id,
      title: `Tráiler — ${detail.title}`,
      subtitle: detail.brand || "Open RTV Colombia",
      artworkUrl: detail.backdropUrl || detail.posterUrl || "",
      mediaType: "video",
      isLive: false,
      assetId: detail.trailerAssetId,
      year: detail._enriched?.year || detail.techSheet?.year || "",
      baseUrlHls: detail.baseUrlHls || API.getBaseUrlHls(),
      resumePositionMs: 0
    });
  }

  function playFromDetail(detail, startIdx, seasonIdx) {
    if (!detail) return;
    previewEngine.stop();
    try {
      const saved = getProgress(detail.id);
      const baseUrlHls = detail.baseUrlHls || API.getBaseUrlHls();
      const cmsBaseUrl = detail.cmsBaseUrl || API.getActiveCmsBaseUrl?.() || "";
      const meta = resolvePlayerMetadataSync(detail);
      const videoMeta = Object.assign({
        trailerAssetId: detail.trailerAssetId || "",
        cmsBaseUrl,
        rankedPlayback: !state.kidsMode && Boolean(cmsBaseUrl),
        commentsEnabled: !state.kidsMode && Boolean(cmsBaseUrl) && /^[1-9]\d{0,8}$/.test(String(detail.id))
      }, meta);

      if (detail.streamUrl) {
        state.activePlayContext = { card: detail };
        const resumeMs = saved && !saved.completed && saved.positionMs > 5000 ? saved.positionMs : 0;
        callNativePlayer(Object.assign({
          itemId: String(detail.id),
          title: detail.title,
          subtitle: detail.brand || detail.category || "",
          artworkUrl: detail.backdropUrl || detail.posterUrl || "",
          mediaType: detail.mediaType === "audio" ? "audio" : "video",
          isLive: Boolean(detail.isLive),
          streamUrl: detail.streamUrl,
          resumePositionMs: resumeMs
        }, videoMeta));
        return;
      }

      if (detail.mediaType === "video" && detail.videoAssetId) {
        state.activePlayContext = { card: detail };
        const resumeMs = saved && !saved.completed && saved.positionMs > 5000 ? saved.positionMs : 0;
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
        }, videoMeta));
        return;
      }

      if (detail.seasons && detail.seasons.length > 0) {
        const sIdx = seasonIdx ?? (state.detailData === detail ? state.detailSeasonIdx : 0);
        const season = detail.seasons[sIdx] || detail.seasons[0];
        const playlist = detail.seasons.flatMap((s, si) => s.episodes.map((ep) => ({
          episodeId: String(ep.episodeId),
          title: detail.title,
          episodeTitle: ep.title,
          episodeNumber: String(ep.num),
          episodeSynopsis: ep.synopsis || "",
          seasonId: String(si),
          seasonTitle: s.title,
          subtitle: [s.title, ep.label && ep.label !== ep.title ? ep.label : "", ep.title].filter(Boolean).join(" · "),
          artworkUrl: ep.artworkUrl || detail.backdropUrl || "",
          videoNodeId: String(ep.videoNodeId || ep.episodeId),
          assetId: ep.assetId || "",
          duration: ep.duration || ""
        })));
        if (!playlist.length) throw new Error("Sin capítulos");
        const selected = season.episodes[startIdx ?? 0];
        const prefId = startIdx == null && saved?.episodeId ? String(saved.episodeId) : selected && String(selected.episodeId);
        const prefIdx = playlist.findIndex((ep) => ep.episodeId === prefId);
        const selIdx = selected ? playlist.findIndex((ep) => ep.episodeId === String(selected.episodeId)) : 0;
        const idx = prefIdx >= 0 ? prefIdx : Math.max(0, selIdx);
        const resumeMs = startIdx == null && saved && !saved.completed &&
          playlist[idx].episodeId === String(saved.episodeId) && saved.positionMs > 5000 ? saved.positionMs : 0;
        state.activePlayContext = { card: detail };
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
        }, videoMeta));
        return;
      }

      if (detail.audios && detail.audios.length > 0) {
        let idx = typeof startIdx === "number" ? startIdx : 0;
        let resumeMs = 0;
        if (startIdx == null && saved?.episodeId) {
          const found = detail.audios.findIndex((a) => String(a.episodeId) === String(saved.episodeId));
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
      throw new Error("Sin fuente");
    } catch (_) {
      showToast("Este contenido no tiene reproducción disponible ahora.");
    }
  }

  function playLiveChannel(ch) {
    if (!ch || !ch.streamUrl) return;
    previewEngine.stop();
    const isRadio = ch.mediaType === "audio";
    callNativePlayer({
      itemId: "live:" + (ch.id || ch.name),
      title: ch.name || ch.title || "En Vivo",
      subtitle: ch.currentShow || ch.tagline || "Señal en vivo",
      artworkUrl: ch.coverUrl || ch.logoUrl || "",
      mediaType: isRadio ? "audio" : "video",
      isLive: true,
      streamUrl: ch.streamUrl
    });
  }

  function onPlaybackResult(res) {
    if (!res || res.isLive || !res.itemId || String(res.itemId).startsWith("trailer:")) return;
    const ctx = state.activePlayContext;
    const id = String(res.itemId);
    const prev = state.progress[id] || {};
    const pos = Math.max(0, Number(res.positionMs) || 0);
    const dur = Math.max(0, Number(res.durationMs) || 0);
    if (res.restartedFromBeginning && pos < 5000) {
      delete state.progress[id];
    } else if (pos > 3000 || res.completed) {
      state.progress[id] = {
        id,
        episodeId: res.episodeId || prev.episodeId || "",
        episodeTitle: res.episodeTitle || prev.episodeTitle || "",
        positionMs: pos,
        durationMs: dur,
        completed: Boolean(res.completed),
        updatedAt: Date.now(),
        card: ctx && String(ctx.card?.id) === id ? Object.assign({}, ctx.card) : prev.card
      };
    }
    writeJSON(STORAGE.progress, state.progress);
    if (state.tab === "inicio" && !state.detailOpen) {
      if (state.homeSectionView) renderHomeSectionView();
      else renderHome();
    }
    if (state.detailOpen && state.detailData && String(state.detailData.id) === id) {
      const playBtn = detailContent.querySelector("[data-action='detail-play']");
      if (playBtn) {
        const p = getProgress(id);
        playBtn.innerHTML = `${ICONS.play} ${p && !p.completed && p.positionMs > 5000 ? `Continuar ${formatMs(p.positionMs)}` : "Reproducir"}`;
      }
    }
  }

  // ====== RENDER HELPERS ======
  function publicArtwork(src) {
    return false;
  }

  function posterMarkup(src, title, eager) {
    const sourceUrl = API.safeMediaUrl(src);
    const img = webArtwork[sourceUrl] || sourceUrl;
    if (!img) return `<div class="card-fallback">${esc(title)}</div>`;
    const dimensions = ' width="400" height="600"';
    const source = web && !eager && "IntersectionObserver" in window
      ? `data-catalog-art="${esc(img)}"` : `src="${esc(img)}" loading="${eager ? "eager" : "lazy"}"`;
    return `<img ${source}${dimensions} alt="" decoding="async"${publicArtwork(img) ? ' crossorigin="anonymous"' : ""} onerror="this.hidden=true;this.nextElementSibling.hidden=false" /><div class="card-fallback" hidden>${esc(title)}</div>`;
  }

  function cardHTML(card, opts = {}) {
    const k = registerCard(card);
    const wide = Boolean(opts.wide);
    const rank = opts.rank || 0;
    const saved = getProgress(card.id);
    const pct = saved && saved.durationMs > 0 ? Math.min(100, Math.round((saved.positionMs / saved.durationMs) * 100)) : 0;
    const imgSrc = wide ? (card.backdropUrl || card.posterUrl) : (card.posterUrl || card.backdropUrl);
    let badge = "";
    if (card.isLive) badge = '<span class="card-badge badge-live">EN VIVO</span>';
    else if (card.mediaType === "audio") badge = '<span class="card-badge badge-audio">AUDIO</span>';
    else if (card.badge) badge = `<span class="card-badge badge-estreno">${esc(card.badge)}</span>`;
    const sub = opts.sub || (saved && !saved.completed && saved.episodeTitle ? saved.episodeTitle : (card.brand || card.category || ""));
    const href = web && /^[1-9][0-9]{0,8}$/.test(String(card.id)) && !card.isLive ? "/titulo/" + card.id : "";
    const tag = href ? "a" : "button";
    return `<${tag}${href ? ` href="${href}"` : ""} class="media-card${wide ? " wide" : ""}${rank ? " ranked" : ""}" data-action="open-card" data-card-key="${esc(k)}">
      ${rank ? `<span class="rank-num" aria-hidden="true">${rank}</span>` : ""}
      <div class="card-poster">
        ${posterMarkup(imgSrc, card.title, opts.eager)}
        ${badge}
        ${pct > 2 && !saved.completed ? `<div class="card-progress"><div class="card-progress-fill" style="width:${pct}%"></div></div>` : ""}
      </div>
      <div class="card-title">${esc(card.title)}</div>
      ${sub ? `<div class="card-sub">${esc(sub)}</div>` : ""}
    </${tag}>`;
  }

  function getContinueItems() {
    return Object.values(state.progress)
      .filter((p) => p && p.card && !p.completed && p.positionMs > 5000)
      .filter((p) => !state.kidsMode || p.card.isKids)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 12);
  }

  function skeletonHTML() {
    return `<div class="skeleton-hero"></div>
      <div class="skeleton-row">${"<div class='skeleton-card'></div>".repeat(6)}</div>
      <div class="skeleton-row">${"<div class='skeleton-card'></div>".repeat(6)}</div>`;
  }

  // ====== HOME ======
  const webPreviewsPlayed = new Set();
  const reducePreviewMotion = matchMedia("(prefers-reduced-motion: reduce)");

  function playHeroPreview(hero, card, automatic = false) {
    const video = hero.querySelector(".hero-video");
    const button = hero.querySelector('[data-action="hero-preview"]');
    if (!video || !state.isOnline || state.detailOpen || document.hidden || !card || card.mediaType === "audio" || card.isLive) return;
    const key = cardKey(card);
    if (automatic && (!heroVisible || reducePreviewMotion.matches || navigator.connection?.saveData || webPreviewsPlayed.has(key))) return;
    if (automatic) webPreviewsPlayed.add(key);
    else state.manualHeroPreview = true;
    const label = button?.querySelector(".hero-action-label");
    const feedback = hero.querySelector(".web-preview-status");
    const directUrl = automatic && card.previewVideoUrl ? API.safeMediaUrl(card.previewVideoUrl) : "";
    previewEngine.play(video, card, automatic ? 1800 : 0, {
      directUrl: directUrl || undefined,
      preferAudio: !automatic && !state.previewMuted,
      allowAudio: !automatic,
      canStart: () => !state.detailOpen && (!automatic || heroVisible),
      onState: (status) => {
        if (!video.isConnected) return;
        if (status === "ended" || status === "unavailable" || status === "stopped") {
          if (!automatic) state.manualHeroPreview = false;
        }
        hero.classList.toggle("web-preview-playing", status === "playing");
        hero.classList.toggle("web-preview-has-audio", status === "playing" && Boolean(previewEngine.activeHasAudio));
        if (button && label) {
          const active = status === "loading" || status === "playing";
          const action = status === "loading" ? "Cancelar avance" : status === "playing" ? "Detener avance" : "Ver avance";
          label.textContent = action;
          button.setAttribute("aria-label", action);
          button.title = action;
          const svg = button.querySelector("svg");
          if (svg) svg.outerHTML = active ? ICONS.stop : ICONS.preview;
        }
        if (feedback) feedback.textContent = status === "unavailable" && !automatic ? "El avance no está disponible." : "";
      }
    });
  }

  const HERO_BATCH_SIZE = 3;
  const HERO_RECENT_MAX = 12;

  function shuffleArray(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function heroCardId(card) {
    return String(card?.id || card?.slug || card?.title || "").trim();
  }

  function readHeroRecent(kidsMode) {
    const key = kidsMode ? STORAGE.heroRecentKids : STORAGE.heroRecent;
    const raw = readJSON(key, []);
    return Array.isArray(raw) ? raw.map(String) : [];
  }

  function recordHeroRecent(cards, kidsMode) {
    const key = kidsMode ? STORAGE.heroRecentKids : STORAGE.heroRecent;
    const prev = readHeroRecent(kidsMode);
    const nextIds = cards.map(heroCardId).filter(Boolean);
    const merged = [...nextIds, ...prev.filter((id) => !nextIds.includes(id))].slice(0, HERO_RECENT_MAX);
    writeJSON(key, merged);
  }

  function buildHeroPool(home, kidsMode) {
    const rawHero = Array.isArray(home?.hero) ? home.hero : [];
    const rawRows = Array.isArray(home?.rows) ? home.rows : [];
    const all = [...rawHero, ...rawRows.flatMap((r) => r.items || [])];
    const seen = new Set();
    const strict = [];
    for (const c of all) {
      if (!c) continue;
      if (kidsMode && !c.isKids) continue;
      if (c.mediaType === "audio" || c.isLive) continue;
      if (!c.backdropUrl && !c.posterUrl) continue;
      const id = heroCardId(c);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      strict.push(c);
    }
    const base = strict.length ? strict : rawHero.filter((c) => c && (!kidsMode || c.isKids));
    const recentSet = new Set(readHeroRecent(kidsMode));
    const fresh = shuffleArray(base.filter((c) => !recentSet.has(heroCardId(c))));
    const seenBefore = shuffleArray(base.filter((c) => recentSet.has(heroCardId(c))));
    return [...fresh, ...seenBefore];
  }

  function takeNextHeroBatch(batchSize = HERO_BATCH_SIZE) {
    const pool = state.heroPool;
    if (!pool.length) return [];
    if (pool.length <= batchSize) {
      recordHeroRecent(pool, state.kidsMode);
      return pool.slice();
    }
    const prevIds = new Set(state.heroItems.map(heroCardId));
    if (state.heroPoolCursor >= pool.length) {
      const rest = shuffleArray(pool.filter((c) => !prevIds.has(heroCardId(c))));
      const tail = shuffleArray(pool.filter((c) => prevIds.has(heroCardId(c))));
      state.heroPool = [...rest, ...tail];
      state.heroPoolCursor = 0;
    }
    let slice = state.heroPool.slice(state.heroPoolCursor, state.heroPoolCursor + batchSize);
    state.heroPoolCursor += slice.length;
    if (slice.length < batchSize) {
      const pickedIds = new Set(slice.map(heroCardId));
      const filler = shuffleArray(state.heroPool.filter((c) => !pickedIds.has(heroCardId(c)) && !prevIds.has(heroCardId(c))));
      for (const item of filler) {
        if (slice.length >= batchSize) break;
        slice.push(item);
      }
      state.heroPoolCursor = state.heroPool.length;
    }
    slice.forEach((item) => webPreviewsPlayed.delete(cardKey(item)));
    recordHeroRecent(slice, state.kidsMode);
    return slice;
  }

  function advanceHero(dir = 1) {
    if (!state.heroItems.length) return;
    state.manualHeroPreview = false;
    if (dir >= 0) {
      if (state.heroIndex + 1 < state.heroItems.length) {
        state.heroIndex++;
      } else if (state.heroPool.length > state.heroItems.length) {
        state.heroItems = takeNextHeroBatch(HERO_BATCH_SIZE);
        state.heroIndex = 0;
      } else {
        state.heroIndex = 0;
      }
      renderHero({ animate: true, dir: 1 });
    } else {
      state.heroIndex = (state.heroIndex - 1 + state.heroItems.length) % state.heroItems.length;
      renderHero({ animate: true, dir: -1 });
    }
  }

  function renderHero(opts = {}) {
    const heroEl = appContent.querySelector("#hero-billboard");
    if (!heroEl || !state.heroItems.length) return;
    if (web) previewEngine.stop();
    const animate = Boolean(opts.animate);
    const dir = opts.dir === -1 ? -1 : 1;
    const prevBackdrop = animate ? lastHeroBackdrop : "";
    const item = state.heroItems[state.heroIndex % state.heroItems.length];
    const k = registerCard(item);
    const saved = getProgress(item.id);
    const inList = isInMyList(item);
    const listAction = inList ? "Quitar de Mi Lista" : "Agregar a Mi Lista";
    const rawImg = item.backdropUrl || item.posterUrl || "";
    const safeMobile = web && API.safeMediaUrl(item.mobileBackdropUrl);
    const mobileImage = webArtwork[safeMobile] || safeMobile;
    const safeImage = rawImg ? API.safeMediaUrl(rawImg) : "";
    const imgSrc = webArtwork[safeImage] || safeImage;
    const metaParts = [];
    if (item.classification) metaParts.push(`<span class="chip">${esc(item.classification)}</span>`);
    if (item.duration) metaParts.push(`<span>${esc(item.duration)}</span>`);
    if (!web || item.mediaType === "audio") metaParts.push(`<span>${item.mediaType === "audio" ? "Audio" : "Video HD"}</span>`);

    if (heroOutTimer) {
      clearTimeout(heroOutTimer);
      heroOutTimer = null;
    }
    const dirCls = dir >= 0 ? "next" : "prev";
    const outgoingHTML = prevBackdrop
      ? `<div class="hero-media hero-media-out dir-${dirCls}" aria-hidden="true"><img class="hero-img" src="${esc(prevBackdrop)}" alt="" /></div>`
      : "";

    heroEl.classList.toggle("hero-paused", !heroVisible || heroHovered || state.detailOpen);
    heroEl.classList.remove("web-preview-playing", "web-preview-has-audio");
    heroEl.innerHTML = `
      ${outgoingHTML}
      <div class="hero-media${animate ? ` hero-enter-${dirCls}` : ""}">
        ${imgSrc ? `<picture>
          ${mobileImage ? `<source media="(max-width: 767px)" srcset="${esc(mobileImage)}" />` : ""}
          <img class="hero-img hero-kenburns" src="${esc(imgSrc)}" alt="" fetchpriority="high" decoding="async"${publicArtwork(imgSrc) && (!mobileImage || publicArtwork(mobileImage)) ? ' crossorigin="anonymous"' : ""} />
        </picture>` : ""}
        <video class="hero-video" id="hero-video" ${web ? "muted aria-hidden=\"true\"" : ""} playsinline preload="none"></video>
      </div>
      <div class="hero-scrim"></div>
      ${state.heroItems.length > 1 ? `
        <button type="button" class="hero-nav-btn prev" data-action="hero-prev" aria-label="Destacado anterior">${ICONS.chevronLeft}</button>
        <button type="button" class="hero-nav-btn next" data-action="hero-next" aria-label="Siguiente destacado">${ICONS.chevronRight}</button>
      ` : ""}
      <div class="hero-content${animate ? ` hero-content-enter-${dirCls}` : ""}">
        <div class="hero-eyebrow">
          <span>${esc(item.brand || (API.getActiveProvider?.()?.name || "OPEN RTV COLOMBIA"))}</span>
          ${item.badge ? `<span class="pill-live">${esc(item.badge)}</span>` : ""}
          <span class="hero-preview-pill"><span class="hero-preview-dot"></span>AVANCE</span>
        </div>
        <h1 class="hero-title">${esc(item.title)}</h1>
        ${metaParts.length ? `<div class="hero-meta">${metaParts.join("")}</div>` : ""}
        ${item.synopsis ? `<p class="hero-synopsis">${esc(item.synopsis)}</p>` : ""}
        <div class="hero-actions">
          <button class="btn btn-primary" data-action="hero-play" data-card-key="${esc(k)}">
            ${ICONS.play} ${saved && !saved.completed && saved.positionMs > 5000 ? `Continuar ${formatMs(saved.positionMs)}` : "Reproducir"}
          </button>
          <button class="btn btn-secondary hero-secondary" data-action="open-card" data-card-key="${esc(k)}" aria-label="Detalles" title="Detalles">
            ${ICONS.info} <span class="hero-action-label">Detalles</span>
          </button>
          ${web && item.mediaType !== "audio" && !item.isLive
            ? `<button type="button" class="btn btn-secondary hero-secondary web-hero-preview" data-action="hero-preview"
                data-card-key="${esc(k)}" aria-label="Ver avance" title="Ver avance">${ICONS.preview} <span class="hero-action-label">Ver avance</span></button>`
            : ""}
          <button class="btn btn-ghost btn-icon" data-action="toggle-list" data-card-key="${esc(k)}" aria-label="${listAction}" title="${listAction}">
            ${inList ? ICONS.check : ICONS.plus}
          </button>
          <button class="btn btn-ghost btn-icon${web ? " hero-mute-btn" : ""}" data-action="toggle-mute" aria-label="Silenciar o activar audio">
            ${state.previewMuted ? ICONS.mute : ICONS.sound}
          </button>
        </div>
        ${web ? '<p class="web-preview-status" role="status"></p>' : ""}
      </div>
      <div class="hero-dots">
        ${state.heroItems.map((_, i) => `<button class="hero-dot${i === state.heroIndex ? " active" : ""}" data-action="hero-dot" data-idx="${i}"
          aria-label="Destacado ${i + 1}" ${i === state.heroIndex ? 'aria-current="true"' : ""}>${i === state.heroIndex ? '<span class="hero-dot-fill"></span>' : ""}</button>`).join("")}
      </div>`;

    lastHeroBackdrop = imgSrc;
    const outEl = heroEl.querySelector(".hero-media-out");
    if (outEl) {
      const cleanOut = () => {
        if (outEl.parentElement) outEl.remove();
      };
      outEl.addEventListener("animationend", cleanOut, { once: true });
      heroOutTimer = setTimeout(cleanOut, 540);
    }

    const videoEl = heroEl.querySelector("#hero-video");
    if (!web && videoEl && !state.detailOpen && heroVisible) {
      previewEngine.play(videoEl, item, 900);
    } else if (web && heroObserver && heroVisible) {
      playHeroPreview(heroEl, item, true);
    }
    clearInterval(heroRotateTimer);
    const rotateMs = web ? 14000 : 16000;
    if ((state.heroItems.length > 1 || state.heroPool.length > state.heroItems.length) && !reducePreviewMotion.matches) {
      heroRotateTimer = setInterval(() => {
        if (state.tab !== "inicio" || state.detailOpen || document.hidden || !heroVisible || heroHovered || state.manualHeroPreview) return;
        advanceHero(1);
      }, rotateMs);
    }
  }

  function bindHeroSwipe() {
    const heroEl = appContent.querySelector("#hero-billboard");
    if (!heroEl) return;
    if (heroObserver) {
      heroObserver.disconnect();
      heroObserver = null;
    }
    if ("IntersectionObserver" in window) {
      heroObserver = new IntersectionObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        heroVisible = entry.intersectionRatio > 0.35;
        heroEl.classList.toggle("hero-paused", !heroVisible || state.detailOpen);
        if (!heroVisible) {
          previewEngine.pause();
        } else if (!state.detailOpen && !document.hidden) {
          if (web && !previewEngine.videoEl) {
            playHeroPreview(heroEl, state.heroItems[state.heroIndex % state.heroItems.length], true);
          } else previewEngine.resume();
        }
      }, { threshold: [0, 0.35, 0.8] });
      heroObserver.observe(heroEl);
    } else if (web) {
      playHeroPreview(heroEl, state.heroItems[state.heroIndex % state.heroItems.length], true);
    }
    let startX = 0;
    let startY = 0;
    let dragging = false;
    let lastDx = 0;

    const resetDrag = () => {
      const media = heroEl.querySelector(".hero-media:not(.hero-media-out)");
      const content = heroEl.querySelector(".hero-content");
      [media, content].forEach((el) => {
        if (!el) return;
        el.style.transition = "transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.28s ease";
        el.style.transform = "";
        el.style.opacity = "";
      });
    };

    heroEl.addEventListener("touchstart", (e) => {
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      dragging = false;
      lastDx = 0;
    }, { passive: true });

    heroEl.addEventListener("touchmove", (e) => {
      if (state.heroItems.length <= 1) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      if (!dragging && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        dragging = true;
      }
      if (!dragging) return;
      lastDx = dx;
      const media = heroEl.querySelector(".hero-media:not(.hero-media-out)");
      const content = heroEl.querySelector(".hero-content");
      const fade = Math.max(0.55, 1 - Math.abs(dx) / 360);
      if (media) {
        media.style.transition = "none";
        media.style.transform = `translate3d(${(dx * 0.28).toFixed(1)}px, 0, 0)`;
        media.style.opacity = String(fade);
      }
      if (content) {
        content.style.transition = "none";
        content.style.transform = `translate3d(${(dx * 0.45).toFixed(1)}px, 0, 0)`;
        content.style.opacity = String(fade);
      }
    }, { passive: true });

    heroEl.addEventListener("touchend", (e) => {
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2 && (state.heroItems.length > 1 || state.heroPool.length > state.heroItems.length)) {
        const dir = dx < 0 ? 1 : -1;
        advanceHero(dir);
      } else if (dragging || Math.abs(lastDx) > 0) {
        resetDrag();
      }
      dragging = false;
      lastDx = 0;
    }, { passive: true });

    heroEl.addEventListener("mouseenter", () => {
      heroHovered = true;
      heroEl.classList.add("hero-paused");
    });
    heroEl.addEventListener("mouseleave", () => {
      heroHovered = false;
      heroEl.classList.toggle("hero-paused", !heroVisible || state.detailOpen);
    });
    heroEl.addEventListener("focusin", () => {
      heroHovered = true;
      heroEl.classList.add("hero-paused");
    });
    heroEl.addEventListener("focusout", (e) => {
      if (!heroEl.contains(e.relatedTarget)) {
        heroHovered = false;
        heroEl.classList.toggle("hero-paused", !heroVisible || state.detailOpen);
      }
    });
    heroEl.addEventListener("touchcancel", () => {
      if (dragging) resetDrag();
      dragging = false;
      lastDx = 0;
    }, { passive: true });
  }

  function rowCarouselHTML(trackContent) {
    return `<div class="row-carousel">
      <button type="button" class="row-arrow row-arrow-prev" data-action="row-scroll" data-dir="-1" aria-label="Desplazar a la izquierda">${ICONS.chevronLeft}</button>
      <div class="row-track">${trackContent}</div>
      <button type="button" class="row-arrow row-arrow-next" data-action="row-scroll" data-dir="1" aria-label="Desplazar a la derecha">${ICONS.chevronRight}</button>
    </div>`;
  }

  function bindRowCarousels(root) {
    if (!root) return;
    const carousels = root.querySelectorAll(".row-carousel");
    carousels.forEach((carousel) => {
      const track = carousel.querySelector(".row-track");
      if (!track || track.dataset.carouselBound) return;
      track.dataset.carouselBound = "1";
      const update = () => {
        const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
        carousel.classList.toggle("has-prev", track.scrollLeft > 4);
        carousel.classList.toggle("has-next", maxScroll - track.scrollLeft > 4);
      };
      track.addEventListener("scroll", update, { passive: true });
      if ("ResizeObserver" in window) {
        const ro = new ResizeObserver(update);
        ro.observe(track);
      }
      requestAnimationFrame(update);
    });
  }

  function rowHeaderHTML(title, count, sectionType, sectionKey) {
    if (!count) {
      return `<div class="row-header"><h2 class="row-title">${esc(title)}</h2></div>`;
    }
    return `<div class="row-header row-header-clickable" data-action="open-home-section" data-section-type="${esc(sectionType)}" data-section-key="${esc(sectionKey)}">
      <h2 class="row-title">${esc(title)}</h2>
      <button type="button" class="row-count-btn" data-action="open-home-section" data-section-type="${esc(sectionType)}" data-section-key="${esc(sectionKey)}" aria-label="Ver los ${count} títulos de ${esc(title)}">
        <span>${count}</span>${ICONS.chevronRight}
      </button>
    </div>`;
  }

  async function renderRankings(container) {
    if (!container || state.kidsMode) return;
    let periodSelected = "week";
    const periods = [["week", "Esta semana"], ["month", "Este mes"]];
    const webHeader = () => `<header class="web-ranking-header">
      <h2 class="row-title">Top 10 más vistos</h2>
      <div class="web-ranking-periods" aria-label="Período">
        ${periods.map(([period, label]) => `<button type="button" data-ranking-period="${period}" aria-pressed="${period === periodSelected}">${label}</button>`).join("")}
      </div>
    </header>`;
    if (web) container.onclick = (event) => {
      const button = event.target.closest("[data-ranking-period]");
      if (!button) return;
      periodSelected = button.dataset.rankingPeriod;
      container.querySelectorAll("[data-ranking-period]").forEach((el) =>
        el.setAttribute("aria-pressed", String(el === button)));
      container.querySelectorAll("[data-ranking-panel]").forEach((el) => { el.hidden = el.dataset.rankingPanel !== periodSelected; });
    };
    const renderMarkup = (results, message) => (web ? webHeader() : "") + [
      ["week", "Top 10 de esta semana"],
      ["month", "Top 10 de este mes"]
    ].map(([period, title]) => {
      const items = results?.[period] || [];
      return `<section class="row-section"${web ? ` data-ranking-panel="${period}" aria-label="${title}"${period === periodSelected ? "" : " hidden"}` : ""}>
        ${web ? "" : rowHeaderHTML(title, items.length, "ranking", period)}
        ${items.length ? rowCarouselHTML(items.map(({ card, rank }, i) => cardHTML(card, { rank, eager: !web && i < 4 })).join("")) : `<p class="ranking-empty">${message}</p>`}
      </section>`;
    }).join("");

    container.innerHTML = state.renderedRankings
      ? renderMarkup(state.renderedRankings.results, state.renderedRankings.message)
      : renderMarkup(null, "Consultando reproducciones…");

    const response = await API.getRankings().catch(() => null);
    if (!container.isConnected || state.tab !== "inicio" || state.kidsMode) return;
    if (state.renderedRankings && state.renderedRankings.response === response) return;

    const known = new Map(
      [...state.heroItems, ...state.currentRows.flatMap((r) => r.items)]
        .filter((c) => c && c.id)
        .map((c) => [String(c.id), c])
    );
    const ids = [...new Set(["week", "month"].flatMap((p) =>
      (response?.[p]?.items || []).slice(0, 10).map((it) => String(it.id))
        .filter((id) => /^[1-9]\d{0,8}$/.test(id) && !known.has(id))
    ))];
    await Promise.all(ids.slice(0, 12).map(async (id) => {
      const d = await API.getProductionDetail(id).catch(() => null);
      if (d && d.title && d.mediaType === "video") known.set(id, d);
    }));
    if (!container.isConnected || state.tab !== "inicio" || state.kidsMode) return;

    const results = {};
    for (const p of ["week", "month"]) {
      results[p] = (response?.[p]?.items || []).slice(0, 10).map((it, i) => ({
        card: known.get(String(it.id)),
        rank: i + 1
      })).filter((x) => x.card && x.card.mediaType === "video");
    }
    const message = response ? "Todavía no hay reproducciones para este período." : "Ranking no disponible por ahora.";
    state.renderedRankings = { response, results, message };
    container.innerHTML = renderMarkup(results, message);
    bindRowCarousels(container);
  }

  function paintHome(home, opts = {}) {
    state.lastHomeData = home;
    const rawHero = (home.hero || []);
    const rawRows = (home.rows || []);
    const modeKey = state.kidsMode ? "kids" : "main";
    const needNewBatch = Boolean(opts.reshuffle) || !state.heroItems.length || state.heroBatchMode !== modeKey;
    if (state.kidsMode) {
      state.currentRows = rawRows
        .map((r) => Object.assign({}, r, { items: (r.items || []).filter((c) => c && c.isKids) }))
        .filter((r) => r.items.length > 0);
    } else {
      state.currentRows = rawRows;
    }
    if (needNewBatch) {
      state.heroBatchMode = modeKey;
      state.heroPool = buildHeroPool(home, state.kidsMode);
      state.heroPoolCursor = 0;
      state.heroItems = takeNextHeroBatch(HERO_BATCH_SIZE);
      state.heroIndex = 0;
    } else if (!state.heroPool.length) {
      state.heroPool = buildHeroPool(home, state.kidsMode);
    }
    if (!state.heroItems.length || state.heroIndex >= state.heroItems.length) {
      state.heroIndex = 0;
    }
    if (state.kidsMode && !state.heroItems.length && !state.currentRows.length) {
      appContent.innerHTML = `<div class="page-shell"><div class="state-box">
        <h2>Sin contenido infantil en esta fuente</h2>
        <p>El proveedor activo no tiene títulos marcados como infantiles. Cambia de fuente o sal del Modo Niños.</p>
        <button class="btn btn-primary" data-action="kids-toggle">Salir de Modo Niños</button>
      </div></div>`;
      notifyNativeReady();
      return;
    }
    const cont = getContinueItems();
    const continueHTML = cont.length ? `<section class="row-section">
      ${rowHeaderHTML("Seguir viendo", cont.length, "continue", "continue")}
      ${rowCarouselHTML(cont.map((p, i) => cardHTML(p.card, { wide: true, eager: i < 3, sub: p.episodeTitle || `Reanudar ${formatMs(p.positionMs)}` })).join(""))}
    </section>` : "";
    const rows = state.currentRows.map((row, ri) => {
      if (!row.items || !row.items.length) return "";
      return `<section class="row-section">
        ${rowHeaderHTML(row.title, row.items.length, "row", row.id || String(ri))}
        ${rowCarouselHTML(row.items.map((c, ci) => cardHTML(c, { eager: !web && ri === 0 && ci < 4 })).join(""))}
      </section>`;
    }).filter(Boolean);
    const stats = window.RTVC_WEB || window.AndroidMobile;
    const hasRankings = Boolean(stats?.getRankingsUrl?.() && stats?.getSupabasePublishableKey?.());
    const rankings = !state.kidsMode && hasRankings ? '<div id="rankings-slot"></div>' : "";
    const shelves = web ? [rows[0] || "", rankings, ...rows.slice(1)] : [rankings, ...rows];
    appContent.innerHTML = `
      ${state.heroItems.length ? '<section id="hero-billboard" class="hero"></section>' : ""}
      ${continueHTML}
      ${shelves.join("")}
      ${web?.publicCatalog && !state.kidsMode ? `<footer class="web-site-footer">
        <a class="web-footer-action" href="${esc(web.publicCatalog)}">Catálogo completo</a>
        ${window.RTVC_ASSISTANT?.render(esc) || ""}
      </footer>` : ""}`;
    renderHero();
    bindHeroSwipe();
    bindRowCarousels(appContent);
    notifyNativeReady();
    if (!state.kidsMode && hasRankings) {
      const slot = document.getElementById("rankings-slot");
      if (web && slot && "IntersectionObserver" in window) {
        const observer = new IntersectionObserver(([entry]) => {
          if (!slot.isConnected || entry.isIntersecting) observer.disconnect();
          if (slot.isConnected && entry.isIntersecting) renderRankings(slot);
        }, { rootMargin: "500px" });
        observer.observe(slot);
      } else renderRankings(slot);
    }
  }

  function mapRowToExploreCategory(row) {
    if (!row) return null;
    if (row.isAudio) return "podcast";
    const t = String(row.title || "").toLowerCase();
    if (/p[oó]dcast|o[ií]do/.test(t)) return "podcast";
    if (/documental/.test(t)) return "documentales";
    if (/niñ|aprender es play|infantil/.test(t)) return "infantil";
    if (/serie/.test(t)) return "series";
    if (/pel[ií]cula|cine/.test(t)) return "peliculas";
    return null;
  }

  function resolveHomeSection(view) {
    if (!view) return null;
    if (view.type === "continue") {
      return {
        title: "Seguir viendo",
        items: getContinueItems(),
        isContinue: true,
        isRanking: false,
        exploreCat: null
      };
    }
    if (view.type === "ranking") {
      const items = state.renderedRankings?.results?.[view.key] || [];
      const title = view.key === "week" ? "Top 10 de esta semana" : "Top 10 de este mes";
      return {
        title,
        items,
        isContinue: false,
        isRanking: true,
        exploreCat: null
      };
    }
    const row =
      state.currentRows.find((r) => String(r.id) === String(view.key)) ||
      state.currentRows[Number(view.key)];
    if (!row) return null;
    return {
      title: row.title,
      items: row.items || [],
      isContinue: false,
      isRanking: false,
      exploreCat: mapRowToExploreCategory(row)
    };
  }

  function renderHomeSectionView() {
    if (!state.homeSectionView) return;
    previewEngine.stop();
    const sec = resolveHomeSection(state.homeSectionView);
    if (!sec || !sec.items.length) {
      closeHomeSection();
      return;
    }

    let visibleItems = sec.items;
    let chipsHTML = "";
    if (!sec.isContinue && !sec.isRanking) {
      const catCounts = new Map();
      for (const c of sec.items) {
        const cat = String(c?.category || "").trim();
        if (!cat) continue;
        catCounts.set(cat, (catCounts.get(cat) || 0) + 1);
      }
      let activeCat = state.homeSectionView.filterCat || "all";
      if (activeCat !== "all" && !catCounts.has(activeCat)) {
        activeCat = "all";
        state.homeSectionView.filterCat = "all";
      }
      visibleItems = activeCat === "all"
        ? sec.items
        : sec.items.filter((c) => String(c?.category || "").trim() === activeCat);
      if (catCounts.size >= 2) {
        chipsHTML = `<div class="filter-chips">
          <button type="button" class="filter-chip${activeCat === "all" ? " active" : ""}" data-action="home-section-filter" data-cat="all">Todos (${sec.items.length})</button>
          ${[...catCounts.entries()].map(([cat, cnt]) =>
            `<button type="button" class="filter-chip${activeCat === cat ? " active" : ""}" data-action="home-section-filter" data-cat="${esc(cat)}">${esc(cat)} (${cnt})</button>`
          ).join("")}
        </div>`;
      }
    }

    const chipMeta = sec.exploreCat ? EXPLORE_CHIPS.find((c) => c.key === sec.exploreCat) : null;
    const exploreBtnHTML = chipMeta
      ? `<button type="button" class="section-explore-btn" data-action="home-section-explore" data-cat="${esc(sec.exploreCat)}">Explorar ${esc(chipMeta.label)} ${ICONS.chevronRight}</button>`
      : "";

    let gridHTML = "";
    if (sec.isContinue) {
      gridHTML = `<div class="poster-grid wide-grid">${visibleItems.map((p, i) =>
        cardHTML(p.card, { wide: true, eager: i < 6, sub: p.episodeTitle || `Reanudar ${formatMs(p.positionMs)}` })
      ).join("")}</div>`;
    } else if (sec.isRanking) {
      gridHTML = `<div class="poster-grid ranked-grid">${visibleItems.map(({ card, rank }, i) =>
        cardHTML(card, { rank, eager: i < 6 })
      ).join("")}</div>`;
    } else {
      gridHTML = `<div class="poster-grid">${visibleItems.map((c, i) =>
        cardHTML(c, { eager: i < 9 })
      ).join("")}</div>`;
    }

    appContent.innerHTML = `<div class="page-shell">
      <div class="dl-series-bar">
        <button type="button" class="dl-back-btn" data-action="home-section-back">${ICONS.back} Inicio</button>
        ${exploreBtnHTML}
      </div>
      <h1 class="page-title">${esc(sec.title)}</h1>
      <p class="page-subtitle">${sec.items.length} ${sec.items.length === 1 ? "título" : "títulos"} en esta sección</p>
      ${chipsHTML}
      ${gridHTML}
    </div>`;
  }

  function openHomeSection(type, key) {
    state.homeSectionView = {
      type: String(type || "row"),
      key: String(key || ""),
      filterCat: "all",
      savedScrollY: window.scrollY || 0
    };
    window.scrollTo({ top: 0, behavior: "auto" });
    renderHomeSectionView();
  }

  function closeHomeSection() {
    const savedY = state.homeSectionView?.savedScrollY || 0;
    state.homeSectionView = null;
    if (state.lastHomeData) paintHome(state.lastHomeData);
    else renderHome(false);
    requestAnimationFrame(() => window.scrollTo({ top: savedY, behavior: "auto" }));
  }

  async function renderHome(force = false) {
    previewEngine.stop();
    if (!force && state.homeSectionView) {
      renderHomeSectionView();
      return;
    }
    let paintedFromCache = false;
    if (!force && !state.kidsMode) {
      const cachedHome = API.getHomeCachedSync ? API.getHomeCachedSync() : null;
      if (cachedHome && (cachedHome.hero?.length || cachedHome.rows?.length)) {
        paintHome(cachedHome);
        paintedFromCache = true;
      }
    }
    if (!paintedFromCache && (!state.heroItems.length || force) && !state.homeSectionView && (state.kidsMode || !appContent.querySelector("[data-web-catalog-preview]"))) {
      appContent.innerHTML = skeletonHTML();
    }
    try {
      const prevSig = state.lastCatalogSig;
      const home = state.kidsMode && API.getKidsHome
        ? await API.getKidsHome(Boolean(force))
        : await API.getHome(Boolean(force));
      state.lastRefreshAt = Date.now();
      if (state.tab !== "inicio") return;
      if (home && home.noProvider) {
        notifyNativeReady();
        openOnboarding(1);
        return;
      }
      const nextSig = `${state.kidsMode ? "k" : "m"}|${(home.hero || []).map(heroCardId).join(",")}|${(home.rows || []).map((r) => `${r.id}:${(r.items || []).length}`).join(",")}`;
      state.lastCatalogSig = nextSig;
      if (state.homeSectionView) {
        state.lastHomeData = home;
        state.heroPool = buildHeroPool(home, state.kidsMode);
        state.currentRows = state.kidsMode
          ? (home.rows || []).map((r) => Object.assign({}, r, { items: (r.items || []).filter((c) => c && c.isKids) })).filter((r) => r.items.length > 0)
          : (home.rows || []);
        renderHomeSectionView();
        return;
      }
      if (!paintedFromCache || force || prevSig !== nextSig) {
        paintHome(home, { reshuffle: Boolean(force) && !paintedFromCache });
      } else {
        state.heroPool = buildHeroPool(home, state.kidsMode);
      }
    } catch (e) {
      if (!paintedFromCache && !state.homeSectionView) {
        const hasDl = state.downloads.items.length > 0;
        appContent.innerHTML = `<div class="page-shell"><div class="state-box">
          <h2>Sin conexión al catálogo</h2>
          <p>${hasDl ? "Puedes ver tus títulos descargados sin conexión a internet." : "Verifica tu conexión a internet e intenta nuevamente."}</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
            ${hasDl ? `<button class="btn btn-primary" data-action="tab" data-tab="descargas">Ver mis descargas</button>` : ""}
            <button class="btn btn-secondary" data-action="refresh">Reintentar</button>
          </div>
        </div></div>`;
        notifyNativeReady();
      }
    }
  }

  // ====== CATEGORY / EXPLORE ======
  async function renderExplore(catKey, showChips = true, force = false) {
    previewEngine.stop();
    if (state.kidsMode) {
      catKey = "infantil";
      showChips = false;
    }
    const meta = EXPLORE_CHIPS.find((c) => c.key === catKey) || EXPLORE_CHIPS[0];
    const chipsHTML = showChips ? `<div class="filter-chips">${EXPLORE_CHIPS.map((c) =>
      `<button class="filter-chip${c.key === meta.key ? " active" : ""}" data-action="explore-chip" data-cat="${c.key}">${c.label}</button>`
    ).join("")}</div>` : "";
    appContent.innerHTML = `<div class="page-shell">
      <h1 class="page-title">${showChips ? "Explorar" : esc(meta.label)}</h1>
      <p class="page-subtitle">${esc(meta.subtitle)}</p>
      ${chipsHTML}
      <div id="cat-grid" class="poster-grid">${"<div class='skeleton-card' style='flex:unset'></div>".repeat(9)}</div>
    </div>`;
    try {
      const data = await API.getCategory(meta.key, force);
      const items = data?.items || data || [];
      const grid = document.getElementById("cat-grid");
      if (!grid) return;
      if (!items.length) {
        grid.outerHTML = `<div class="state-box"><p>No hay títulos disponibles en esta categoría.</p></div>`;
        return;
      }
      grid.innerHTML = items.map((c, i) => cardHTML(c, { eager: i < 6 })).join("");
    } catch (_) {
      const grid = document.getElementById("cat-grid");
      if (grid) grid.outerHTML = `<div class="state-box"><p>No se pudo cargar esta sección.</p><button class="btn btn-primary" data-action="refresh">Reintentar</button></div>`;
    }
  }

  // ====== PODCAST ======
  async function renderPodcast(force = false) {
    previewEngine.stop();
    appContent.innerHTML = `<div class="page-shell">
      <h1 class="page-title">Pódcast y audio</h1>
      <p class="page-subtitle">Radionovelas, crónicas sonoras y series de audio de tu proveedor</p>
      <div id="pod-grid" class="poster-grid">${"<div class='skeleton-card' style='flex:unset'></div>".repeat(9)}</div>
    </div>`;
    try {
      const data = await API.getCategory("podcast", force);
      const rawItems = data?.items || data || [];
      const items = state.kidsMode ? rawItems.filter((c) => c && c.isKids) : rawItems;
      const grid = document.getElementById("pod-grid");
      if (!grid) return;
      grid.innerHTML = items.length ? items.map((c, i) => cardHTML(c, { eager: i < 6 })).join("") : `<div class="state-box"><p>${state.kidsMode ? "No hay pódcast infantiles disponibles." : "Sin pódcast disponibles."}</p></div>`;
    } catch (_) {
      const grid = document.getElementById("pod-grid");
      if (grid) grid.outerHTML = `<div class="state-box"><p>Error al cargar pódcast.</p></div>`;
    }
  }

  // ====== LIVE ======
  async function renderLive(force = false) {
    previewEngine.stop();
    appContent.innerHTML = `<div class="page-shell">
      <h1 class="page-title">En Vivo</h1>
      <p class="page-subtitle">Canales de TV y radio en directo de tu proveedor</p>
      <div id="live-list" class="live-grid"></div>
    </div>`;
    try {
      const channels = await API.getLiveChannels(force);
      state.liveChannels = state.kidsMode ? (channels || []).filter((ch) => ch && ch.isKids) : (channels || []);
      state.lastLiveRefreshAt = Date.now();
      const wrap = document.getElementById("live-list");
      if (!wrap) return;
      if (!state.liveChannels.length) {
        wrap.outerHTML = state.kidsMode
          ? `<div class="state-box"><h3>Canales restringidos en Modo Niños</h3><p>Sal del Modo Niños para ver las señales en directo de tu proveedor.</p><button class="btn btn-primary" data-action="kids-toggle">Salir de Modo Niños</button></div>`
          : `<div class="state-box">
          <h3>Sin canales en vivo</h3>
          <p>El proveedor activo no incluye señales en directo. Agrega una lista M3U o un proveedor compatible con TV en vivo.</p>
          <button class="btn btn-primary" data-action="open-providers">Gestionar proveedores</button>
        </div>`;
        return;
      }
      wrap.innerHTML = state.liveChannels.map((ch, idx) => {
        const pal = Array.isArray(ch.palette) && ch.palette.length >= 2
          ? `linear-gradient(135deg, ${ch.palette[0]}, ${ch.palette[1]})`
          : "linear-gradient(135deg, #1E293B, #0F141C)";
        const isLogo = Boolean(ch.logoUrl);
        const thumbSrc = ch.logoUrl || ch.coverUrl || "";
        const label = ch.name || ch.title || "Canal";
        const sub = ch.currentShow && ch.currentShow !== "Transmisión en vivo 24/7"
          ? `${ch.currentShow}${ch.schedule ? ` · ${ch.schedule}` : ""}`
          : (ch.tagline || ch.type || "Transmisión en vivo");
        return `
        <button class="live-card" data-action="play-live" data-idx="${idx}">
          <div class="live-thumb" style="background:${esc(pal)}">
            ${thumbSrc
              ? `<img src="${esc(API.safeMediaUrl(thumbSrc))}" alt="${esc(label)}" class="${isLogo ? "live-logo" : ""}" loading="lazy" />`
              : `<div class="card-fallback">${esc(label)}</div>`}
          </div>
          <div class="live-info">
            <div class="live-badge-row"><span class="pill-live">${esc(ch.type || "EN VIVO")}</span></div>
            <div class="live-name">${esc(label)}</div>
            <div class="live-desc">${esc(sub)}</div>
          </div>
        </button>`;
      }).join("");
    } catch (_) {
      const wrap = document.getElementById("live-list");
      if (wrap) wrap.innerHTML = `<div class="state-box"><p>No se pudieron cargar las señales en vivo.</p></div>`;
    }
  }

  // ====== DOWNLOADS (100% OFFLINE — 2-LEVEL SERIES FOLDERS) ======
  const downloadSeriesKey = (entry) => webDownloads
    ? JSON.stringify([entry.providerId, entry.itemId]) : String(entry.itemId || entry.title || "serie");

  function downloadThumbnail(source) {
    const url = webDownloads ? API.safeMediaUrl(source) : source;
    const optimized = web && webArtwork[url];
    const local = !optimized && webDownloads?.thumbnail(url);
    return `<div class="ep-thumb dl-thumb">
      ${webDownloads ? `<span class="dl-thumb-fallback" aria-hidden="true">${ICONS.play}</span>` : ""}
      ${url ? `<img src="${esc(optimized || local || url)}" ${local ? `data-original="${esc(url)}"` : ""} alt="" loading="lazy"
        onerror="if (this.dataset.original) { const original = this.dataset.original; delete this.dataset.original; this.src = original; } else this.remove()" />` : ""}
    </div>`;
  }

  function buildDownloadSeriesGroups(items) {
    const moviesAndAudio = [];
    const seriesGroups = new Map();
    for (const it of items) {
      if (it.episodeId && it.mediaType !== "audio") {
        const key = downloadSeriesKey(it);
        if (!seriesGroups.has(key)) {
          seriesGroups.set(key, {
            key,
            title: it.title || "Serie",
            items: [],
            totalBytes: 0,
            activeCount: 0,
            doneCount: 0,
            failedCount: 0,
            pausedCount: 0,
            pctSum: 0,
            thumbSrc: ""
          });
        }
        const g = seriesGroups.get(key);
        g.items.push(it);
        g.totalBytes += Math.max(0, Number(it.bytesDownloaded) || 0);
        if (it.state === "completed") {
          g.doneCount++;
          g.pctSum += 100;
        } else if (it.state === "downloading" || it.state === "queued" || it.state === "preparing") {
          g.activeCount++;
          g.pctSum += Math.max(0, Number(it.percent) || 0);
        } else if (it.state === "failed") {
          g.failedCount++;
          g.pctSum += Math.max(0, Number(it.percent) || 0);
        } else if (it.state === "paused") {
          g.pausedCount++;
          g.pctSum += Math.max(0, Number(it.percent) || 0);
        }
        if (!g.thumbSrc && (it.thumbPath || it.artworkUrl)) {
          g.thumbSrc = it.thumbPath || it.artworkUrl;
        }
      } else {
        moviesAndAudio.push(it);
      }
    }
    return { moviesAndAudio, seriesGroups };
  }

  function storageCardInfo(itemCount, totalLabel) {
    const used = Number(state.downloads.totalBytes) || 0;
    const limit = Number(state.downloads.limitBytes) || 0;
    const free = Number(state.downloads.freeDeviceBytes) || 0;
    const reached = Boolean(state.downloads.limitReached);
    const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
    const barCls = reached || pct >= 98 ? "full" : (pct >= 80 ? "warn" : "");
    const title = limit > 0 ? `${totalLabel} de ${formatLimitBytes(limit)} usados` : `${totalLabel} usados · Sin límite`;
    const subParts = [`${itemCount} ${itemCount === 1 ? "descarga" : "descargas"}`];
    if (webDownloads && state.downloads.storageEstimated) subParts.push(`${formatBytes(free)} libres en el navegador`);
    else if (free > 0) subParts.push(`Libre: ${formatBytes(free)}`);
    return { used, limit, reached, widthPct: Math.max(used > 0 ? 3 : 0, pct), barCls, title, sub: subParts.join(" · ") };
  }

  function storageCardHTML(itemCount, totalLabel) {
    const info = storageCardInfo(itemCount, totalLabel);
    return `<div class="dl-privacy-card">
      <div class="dl-privacy-title" data-dl-storage-title>${esc(info.title)}</div>
      ${info.limit > 0 ? `<div class="dl-quota-bar"><div class="dl-quota-fill ${info.barCls}" data-dl-storage-fill style="width:${info.widthPct}%"></div></div>` : ""}
      <div class="dl-privacy-sub" data-dl-storage-sub>${esc(info.sub)}</div>
      <div class="dl-privacy-actions">
        <button type="button" class="btn btn-secondary btn-sm dl-limit-btn" data-action="dl-open-limit">${ICONS.sliders} Cambiar límite</button>
        ${itemCount > 0 ? `<button type="button" class="btn btn-ghost btn-sm btn-icon" data-action="dl-clear-all" aria-label="Borrar todas las descargas" title="Borrar todas las descargas">${ICONS.trash}</button>` : ""}
      </div>
      ${info.reached ? `<div class="dl-limit-alert">Límite de almacenamiento alcanzado. Libera espacio o aumenta tu límite.</div>` : ""}
    </div>`;
  }

  function patchStorageCard(root, itemCount, totalLabel) {
    const info = storageCardInfo(itemCount, totalLabel);
    const titleEl = root.querySelector("[data-dl-storage-title]");
    const subEl = root.querySelector("[data-dl-storage-sub]");
    const fillEl = root.querySelector("[data-dl-storage-fill]");
    if (titleEl && titleEl.textContent !== info.title) titleEl.textContent = info.title;
    if (subEl && subEl.textContent !== info.sub) subEl.textContent = info.sub;
    if (fillEl) {
      fillEl.style.width = `${info.widthPct}%`;
      fillEl.className = `dl-quota-fill ${info.barCls}`;
    }
  }

  function openDownloadLimitModal() {
    if (!dlLimitModal) return;
    const curBytes = Number(state.downloads.limitBytes) || 0;
    state.dlLimitDraftGb = (curBytes <= 0 || curBytes > DL_MAX_GB * 1024 * 1024 * 1024)
      ? DL_MAX_GB
      : clampLimitGb(Number((curBytes / (1024 * 1024 * 1024)).toFixed(1)));
    state.dlLimitOpen = true;
    dlLimitModal.hidden = false;
    document.body.style.overflow = "hidden";
    renderDownloadLimitModal();
  }

  function closeDownloadLimitModal() {
    if (!dlLimitModal) return;
    state.dlLimitOpen = false;
    dlLimitModal.hidden = true;
    if (!state.detailOpen) document.body.style.overflow = "";
  }

  function updateDownloadLimitSummary() {
    const summaryEl = document.getElementById("dl-limit-summary");
    const warnEl = document.getElementById("dl-limit-warn");
    const readoutEl = document.getElementById("dl-limit-readout");
    const used = Number(state.downloads.totalBytes) || 0;
    const free = Number(state.downloads.freeDeviceBytes) || 0;
    const draftGb = Number(state.dlLimitDraftGb) || 0;
    const draftBytes = draftGb <= 0 ? 0 : Math.round(draftGb * 1024 * 1024 * 1024);
    if (readoutEl) {
      readoutEl.textContent = draftGb <= 0 ? "Sin límite" : `${Number(draftGb.toFixed(1))} GB`;
    }
    if (summaryEl) {
      const parts = [`En uso: ${formatBytes(used)}`];
      if (webDownloads && state.downloads.storageEstimated) parts.push(`Cuota disponible del navegador: ${formatBytes(free)}`);
      else if (free > 0) parts.push(`Espacio libre en dispositivo: ${formatBytes(free)}`);
      summaryEl.textContent = parts.join(" · ");
    }
    if (warnEl) {
      const over = draftBytes > 0 && used > draftBytes;
      warnEl.hidden = !over;
    }
    const barEl = document.getElementById("dl-limit-bar-fill");
    if (barEl) {
      if (draftBytes <= 0) {
        barEl.style.width = "0%";
        barEl.className = "dl-quota-fill";
      } else {
        const pct = Math.min(100, Math.round((used / draftBytes) * 100));
        barEl.style.width = `${Math.max(used > 0 ? 3 : 0, pct)}%`;
        barEl.className = `dl-quota-fill${pct >= 98 ? " full" : (pct >= 80 ? " warn" : "")}`;
      }
    }
  }

  function renderDownloadLimitModal() {
    if (!dlLimitContent) return;
    const presets = [1, 2, 3, 5, 8, 10, 12];
    const draftGb = clampLimitGb(state.dlLimitDraftGb);
    state.dlLimitDraftGb = draftGb;
    dlLimitContent.innerHTML = `
      <div class="dl-limit-header">
        <h2 class="modal-title" style="margin:0;font-size:20px">Límite de descargas</h2>
        <p class="dl-privacy-sub" style="margin:4px 0 0;">Define cuánto espacio máximo puede usar Open RTV Colombia dentro del dispositivo (máximo 12 GB).</p>
      </div>
      <div class="dl-limit-current">
        <div class="dl-limit-readout" id="dl-limit-readout">${Number(draftGb.toFixed(1))} GB</div>
        <div class="dl-privacy-sub" id="dl-limit-summary"></div>
        <div class="dl-quota-bar" style="margin-top:10px;"><div class="dl-quota-fill" id="dl-limit-bar-fill"></div></div>
      </div>
      <div class="dl-limit-presets">
        ${presets.map((gb) => {
          const active = Math.abs(draftGb - gb) < 0.05;
          return `<button type="button" class="dl-limit-preset${active ? " active" : ""}" data-action="dl-limit-preset" data-gb="${gb}">${gb} GB</button>`;
        }).join("")}
      </div>
      <div class="dl-limit-slider-wrap">
        <div class="dl-limit-slider-labels"><span>Ajuste personalizado</span><span>0.5 – 12 GB</span></div>
        <input type="range" id="dl-limit-range" class="dl-limit-range" min="0.5" max="12" step="0.5" value="${draftGb}" />
      </div>
      <div class="dl-limit-warn" id="dl-limit-warn" hidden>
        Tus descargas actuales superan este límite; se pausarán las descargas activas.
      </div>
      <div class="dl-limit-footer">
        <button type="button" class="btn btn-primary" style="width:100%;" data-action="dl-limit-save">Guardar límite</button>
      </div>`;

    const rangeEl = document.getElementById("dl-limit-range");
    if (rangeEl) {
      rangeEl.addEventListener("input", () => {
        state.dlLimitDraftGb = clampLimitGb(rangeEl.value);
        dlLimitContent.querySelectorAll(".dl-limit-preset").forEach((el) => {
          const pGb = Number(el.dataset.gb);
          el.classList.toggle("active", Math.abs(state.dlLimitDraftGb - pGb) < 0.05);
        });
        updateDownloadLimitSummary();
      });
    }
    updateDownloadLimitSummary();
  }

  function renderDownloads() {
    previewEngine.stop();
    const prevScrollY = window.scrollY;
    const rawItems = state.downloads.items || [];
    const items = state.kidsMode ? rawItems.filter((it) => it && it.isKids !== false) : rawItems;
    const total = formatBytes(state.downloads.totalBytes);
    const existingPage = appContent.querySelector(".dl-page");
    const hasLimit = (Number(state.downloads.limitBytes) || 0) > 0;
    const reachedFlag = Number(Boolean(state.downloads.limitReached));

    if (!items.length) {
      state.downloadsSeriesKey = null;
      const emptySig = `empty|${Number(state.kidsMode)}|${Number(hasLimit)}|${reachedFlag}`;
      if (existingPage && existingPage.dataset.dlSig === emptySig) {
        patchStorageCard(existingPage, 0, total);
        return;
      }
      appContent.innerHTML = `<div class="page-shell dl-page" data-dl-sig="${esc(emptySig)}">
        <h1 class="page-title">Descargas</h1>
        ${storageCardHTML(0, total)}
        <div class="state-box">
          <div style="color:var(--cyan);opacity:0.9;">${ICONS.download}</div>
          <h3>Aún no tienes descargas</h3>
          <p>Descarga películas, capítulos de series o temporadas completas para verlas sin conexión solo dentro de Open RTV Colombia.</p>
          <button class="btn btn-primary" data-action="tab" data-tab="inicio">Explorar catálogo</button>
        </div>
      </div>`;
      notifyNativeReady();
      return;
    }

    const { moviesAndAudio, seriesGroups } = buildDownloadSeriesGroups(items);

    const rowInfo = (it, omitSeason) => {
      const isDone = it.state === "completed";
      const isActive = it.state === "downloading" || it.state === "queued" || it.state === "preparing";
      const isPaused = it.state === "paused" || it.state === "failed";
      const pct = Math.max(0, Math.min(100, Number(it.percent) || 0));
      const sizeStr = it.bytesDownloaded > 0 ? formatBytes(it.bytesDownloaded) : "";
      let statusLabel = "Listo para ver sin conexión";
      if (it.state === "preparing") statusLabel = "Preparando…";
      else if (it.state === "queued") statusLabel = !state.isOnline ? "Continúa al volver la conexión" : it.error ? "Reintentando automáticamente…" : "En cola…";
      else if (it.state === "downloading") statusLabel = state.isOnline ? `Descargando ${pct}%` : "Sin conexión · en espera";
      else if (it.state === "paused") {
        if (it.pausedByLimit) statusLabel = `Pausado · límite alcanzado (${formatLimitBytes(state.downloads.limitBytes)})`;
        else statusLabel = state.isOnline ? `En pausa${pct ? ` · ${pct}%` : ""}` : "En pausa · Sin conexión";
      }
      else if (it.state === "failed") statusLabel = state.isOnline ? (webDownloads && it.error || "Error · toca reintentar") : "Sin conexión · espera a conectarte";
      const alert = webDownloads && it.state === "failed";
      const meta = [omitSeason ? "" : it.seasonTitle, sizeStr, alert ? "Por reintentar" : statusLabel].filter(Boolean).join(" · ");
      return { isDone, isActive, isPaused, pct, statusLabel, alert, meta, showBar: !isDone && pct > 0 };
    };

    const rowHTML = (it, omitSeason) => {
      const info = rowInfo(it, omitSeason);
      const thumbSrc = it.thumbPath || it.artworkUrl || "";
      const title = it.episodeTitle || it.title || "Título";
      const resumeDisabled = !state.isOnline;
      return `<div class="dl-card" data-dl-row-id="${esc(it.downloadId)}">
        <button class="dl-card-main" data-action="play-download" data-dl-id="${esc(it.downloadId)}">
          ${downloadThumbnail(thumbSrc)}
          <div class="ep-info">
            <div class="ep-title">${esc(title)}</div>
            <div class="dl-meta" data-dl-meta>${esc(info.meta)}</div>
            <div class="dl-progress-track" data-dl-track${info.showBar ? "" : " hidden"}><div class="dl-progress-fill" data-dl-fill style="width:${info.pct}%"></div></div>
          </div>
        </button>
        <div class="dl-actions">
          ${info.isActive ? `<button class="dl-icon-btn" data-action="dl-pause" data-dl-id="${esc(it.downloadId)}" aria-label="Pausar">${ICONS.pause}</button>` : ""}
          ${info.isPaused ? `<button class="dl-icon-btn${resumeDisabled ? " offline-disabled" : ""}" data-action="dl-resume" data-dl-id="${esc(it.downloadId)}" aria-label="${it.state === "failed" ? "Reintentar" : "Reanudar"}" ${resumeDisabled ? 'aria-disabled="true" disabled' : ""}>${it.state === "failed" ? ICONS.refresh : ICONS.play}</button>` : ""}
          <button class="dl-icon-btn danger" data-action="dl-remove" data-dl-id="${esc(it.downloadId)}" aria-label="Eliminar">${ICONS.trash}</button>
        </div>
        ${info.alert ? `<p class="dl-error">${esc(info.statusLabel)}</p>` : ""}
      </div>`;
    };

    const patchRow = (root, it, omitSeason) => {
      const row = [...root.querySelectorAll("[data-dl-row-id]")].find((el) => el.dataset.dlRowId === it.downloadId);
      if (!row) return;
      const info = rowInfo(it, omitSeason);
      const metaEl = row.querySelector("[data-dl-meta]");
      const trackEl = row.querySelector("[data-dl-track]");
      const fillEl = row.querySelector("[data-dl-fill]");
      if (metaEl && metaEl.textContent !== info.meta) metaEl.textContent = info.meta;
      if (trackEl) trackEl.hidden = !info.showBar;
      if (fillEl) fillEl.style.width = `${info.pct}%`;
    };

    const itemSig = (it) => [it.downloadId, it.state, Number(Boolean(it.pausedByLimit)), it.error || "", it.thumbPath || it.artworkUrl || ""].join("~");

    // Level 2: Inside a Series Folder
    if (state.downloadsSeriesKey) {
      const group = seriesGroups.get(state.downloadsSeriesKey);
      if (!group) {
        state.downloadsSeriesKey = null;
      } else {
        const seasonsMap = new Map();
        for (const it of group.items) {
          const sTitle = it.seasonTitle || "Capítulos";
          if (!seasonsMap.has(sTitle)) {
            seasonsMap.set(sTitle, { title: sTitle, order: Number(it.seasonId) || 0, items: [] });
          }
          seasonsMap.get(sTitle).items.push(it);
        }
        const seasons = [...seasonsMap.values()].sort((a, b) => a.order - b.order);
        seasons.forEach((s) => s.items.sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0)));
        const subtitle = `${group.items.length} ${group.items.length === 1 ? "capítulo" : "capítulos"}${group.totalBytes ? ` · ${formatBytes(group.totalBytes)}` : ""}`;
        const seriesSig = ["series", group.key, Number(state.kidsMode), Number(state.isOnline),
          ...seasons.flatMap((s) => [s.title, ...s.items.map(itemSig)])].join("|");

        if (existingPage && existingPage.dataset.dlSig === seriesSig) {
          const subEl = existingPage.querySelector("[data-dl-series-subtitle]");
          if (subEl && subEl.textContent !== subtitle) subEl.textContent = subtitle;
          for (const s of seasons) {
            for (const it of s.items) patchRow(existingPage, it, true);
          }
          return;
        }

        const seasonsHTML = seasons.map((s) => `<div class="dl-group">
            <h2 class="dl-group-title"><span>${esc(s.title)}</span><span class="row-count">${s.items.length} cap.</span></h2>
            <div class="dl-list">${s.items.map((it) => rowHTML(it, true)).join("")}</div>
          </div>`).join("");

        appContent.innerHTML = `<div class="page-shell dl-page" data-dl-sig="${esc(seriesSig)}">
          <div class="dl-series-bar">
            <button class="dl-back-btn" data-action="dl-series-back">${ICONS.back} Descargas</button>
            <button class="btn btn-ghost btn-sm" data-action="dl-remove-series" data-series-key="${esc(group.key)}">Borrar serie</button>
          </div>
          <h1 class="page-title">${esc(group.title)}</h1>
          <p class="page-subtitle" data-dl-series-subtitle>${esc(subtitle)}</p>
          ${seasonsHTML}
        </div>`;
        if (prevScrollY > 0) window.scrollTo({ top: prevScrollY, behavior: "auto" });
        notifyNativeReady();
        return;
      }
    }

    // Level 1: Compact Series Folders + Standalone Movies/Audio
    const seriesInfo = (g) => {
      const countLabel = `${g.items.length} ${g.items.length === 1 ? "capítulo" : "capítulos"}`;
      const avgPct = g.items.length ? Math.round(g.pctSum / g.items.length) : 0;
      let status = "Listo sin conexión";
      if (g.activeCount > 0) status = !state.isOnline ? "En espera de conexión" : avgPct ? `Descargando ${avgPct}%` : "En cola";
      else if (g.failedCount > 0) status = `${g.failedCount} por reintentar`;
      else if (g.pausedCount > 0) status = `${g.pausedCount} en pausa`;
      else if (g.doneCount < g.items.length) status = `${g.doneCount}/${g.items.length} listos`;
      const meta = [countLabel, g.totalBytes > 0 ? formatBytes(g.totalBytes) : "", status].filter(Boolean).join(" · ");
      return { avgPct, meta, showBar: g.activeCount > 0 && avgPct > 0 };
    };

    const rootSig = ["root", Number(state.kidsMode), Number(state.isOnline), Number(hasLimit), reachedFlag,
      ...[...seriesGroups.values()].map((g) => [g.key, g.items.length, g.activeCount, g.failedCount, g.pausedCount, g.doneCount, g.thumbSrc || ""].join("~")),
      ...moviesAndAudio.map(itemSig)].join("|");

    if (existingPage && existingPage.dataset.dlSig === rootSig) {
      patchStorageCard(existingPage, items.length, total);
      for (const g of seriesGroups.values()) {
        const card = [...existingPage.querySelectorAll("[data-dl-series-card-key]")].find((el) => el.dataset.dlSeriesCardKey === g.key);
        if (!card) continue;
        const info = seriesInfo(g);
        const metaEl = card.querySelector("[data-dl-meta]");
        const trackEl = card.querySelector("[data-dl-track]");
        const fillEl = card.querySelector("[data-dl-fill]");
        if (metaEl && metaEl.textContent !== info.meta) metaEl.textContent = info.meta;
        if (trackEl) trackEl.hidden = !info.showBar;
        if (fillEl) fillEl.style.width = `${info.avgPct}%`;
      }
      for (const it of moviesAndAudio) patchRow(existingPage, it, false);
      return;
    }

    const seriesHTML = seriesGroups.size ? `<div class="dl-group">
      <h2 class="dl-group-title"><span>Series</span><span class="row-count">${seriesGroups.size}</span></h2>
      <div class="dl-list">${[...seriesGroups.values()].map((g) => {
        const info = seriesInfo(g);
        return `<button class="dl-series-card" data-action="dl-open-series" data-series-key="${esc(g.key)}" data-dl-series-card-key="${esc(g.key)}">
          <div class="dl-stack-thumb">
            ${downloadThumbnail(g.thumbSrc)}
          </div>
          <div class="ep-info">
            <div class="ep-title">${esc(g.title)}</div>
            <div class="dl-meta" data-dl-meta>${esc(info.meta)}</div>
            <div class="dl-progress-track" data-dl-track${info.showBar ? "" : " hidden"}><div class="dl-progress-fill" data-dl-fill style="width:${info.avgPct}%"></div></div>
          </div>
          <span class="dl-chevron" aria-hidden="true">${ICONS.chevronRight}</span>
        </button>`;
      }).join("")}</div>
    </div>` : "";

    const singleHTML = moviesAndAudio.length ? `<div class="dl-group">
      ${seriesGroups.size ? `<h2 class="dl-group-title"><span>Películas y audio</span><span class="row-count">${moviesAndAudio.length}</span></h2>` : ""}
      <div class="dl-list">${moviesAndAudio.map((it) => rowHTML(it, false)).join("")}</div>
    </div>` : "";

    appContent.innerHTML = `<div class="page-shell dl-page" data-dl-sig="${esc(rootSig)}">
      <h1 class="page-title">Descargas</h1>
      ${storageCardHTML(items.length, total)}
      ${seriesHTML}
      ${singleHTML}
    </div>`;
    if (prevScrollY > 0) window.scrollTo({ top: prevScrollY, behavior: "auto" });
    notifyNativeReady();
  }

  function playDownloadedEntry(dlId) {
    const entry = state.downloadsById.get(dlId);
    if (!entry) return;
    if (entry.state !== "completed") {
      if (!state.isOnline) {
        showToast("Sin conexión a internet para completar esta descarga.");
        return;
      }
      if (entry.state === "failed") {
        downloadBridge?.resumeDownload?.(dlId);
        showToast("Reintentando descarga…");
      } else if (entry.state === "paused") {
        downloadBridge?.resumeDownload?.(dlId);
        showToast("Reanudando descarga…");
      } else {
        showToast(`Descargando (${entry.percent || 0}%). Espera a que termine para ver sin conexión.`);
      }
      return;
    }
    const saved = getProgress(entry.itemId);
    const isSeriesEp = Boolean(entry.episodeId && entry.mediaType !== "audio");
    const siblings = isSeriesEp
      ? state.downloads.items
          .filter((it) => it.itemId === entry.itemId && it.providerId === entry.providerId && it.state === "completed" && it.mediaType !== "audio")
          .sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0))
      : [];

    if (siblings.length > 0) {
      const idx = Math.max(0, siblings.findIndex((s) => s.downloadId === entry.downloadId));
      const playlist = siblings.map((s) => ({
        episodeId: String(s.episodeId || ""),
        title: s.title || "",
        episodeTitle: s.episodeTitle || s.title || "",
        episodeNumber: String(s.episodeNumber || ""),
        episodeSynopsis: s.synopsis || "",
        seasonId: String(s.seasonId || "0"),
        seasonTitle: s.seasonTitle || "Descargas",
        subtitle: s.subtitle || s.episodeTitle || "",
        artworkUrl: "",
        streamUrl: s.streamUrl || "",
        assetId: s.assetId || "",
        duration: s.duration || ""
      }));
      const resumeMs = saved && !saved.completed && String(saved.episodeId) === String(entry.episodeId) && saved.positionMs > 5000
        ? saved.positionMs : 0;
      callNativePlayer({
        itemId: String(entry.itemId),
        title: entry.title || "Open RTV Colombia",
        subtitle: entry.subtitle || entry.episodeTitle || "",
        artworkUrl: "",
        mediaType: "video",
        isLive: false,
        offlineDownload: Boolean(webDownloads),
        resumePositionMs: resumeMs,
        playlist,
        playlistIndex: idx,
        synopsis: entry.synopsis || "",
        year: entry.year || ""
      });
      return;
    }

    const resumeMs = saved && !saved.completed && saved.positionMs > 5000 ? saved.positionMs : 0;
    callNativePlayer({
      itemId: String(entry.itemId),
      episodeId: String(entry.episodeId || ""),
      title: entry.title || "Open RTV Colombia",
      subtitle: entry.subtitle || entry.episodeTitle || "",
      artworkUrl: "",
      mediaType: entry.mediaType || "video",
      isLive: false,
      streamUrl: entry.streamUrl || "",
      assetId: entry.assetId || "",
      offlineDownload: Boolean(webDownloads),
      resumePositionMs: resumeMs,
      synopsis: entry.synopsis || "",
      year: entry.year || ""
    });
  }

  // ====== MY LIST ======
  function renderMyList() {
    previewEngine.stop();
    const items = state.kidsMode ? state.myList.filter((c) => c.isKids) : state.myList;
    appContent.innerHTML = `<div class="page-shell">
      <h1 class="page-title">Mi Lista</h1>
      <p class="page-subtitle">${items.length} ${items.length === 1 ? "título guardado" : "títulos guardados"}</p>
      ${items.length ? `<div class="poster-grid">${items.map((c, i) => cardHTML(c, { eager: i < 6 })).join("")}</div>` : `
        <div class="state-box">
          <h3>Tu lista está vacía</h3>
          <p>Guarda películas, series o pódcast para verlos después.</p>
          <button class="btn btn-primary" data-action="tab" data-tab="inicio">Explorar catálogo</button>
        </div>`}
    </div>`;
  }

  // ====== SEARCH ======
  function cleanVoiceQuery(raw) {
    return String(raw || "")
      .replace(/[.,;!?¡¿"«»]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  function stripStopwords(q) {
    const stops = new Set(["el", "la", "los", "las", "un", "una", "de", "del", "en", "y", "por", "para", "busca", "buscar", "pon", "ver"]);
    const parts = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1 && !stops.has(w));
    return parts.join(" ");
  }

  function renderSearchView() {
    previewEngine.stop();
    const recentHTML = state.recentSearches.length && !state.searchQuery ? `
      <div class="recent-chips">
        ${state.recentSearches.map((q) => `<button class="recent-chip" data-action="recent-search" data-q="${esc(q)}">${esc(q)}</button>`).join("")}
      </div>` : "";
    appContent.innerHTML = `<div class="page-shell">
      <h1 class="page-title">Buscar</h1>
      <div class="search-bar">
        ${ICONS.search}
        <input id="search-input" class="search-input" type="search" aria-label="Buscar en el catálogo" inputmode="search" enterkeyhint="search" placeholder="Película, serie, actor o pódcast…" value="${esc(state.searchQuery)}" />
        ${state.searchQuery ? `<button class="icon-btn" data-action="clear-search" aria-label="Limpiar">${ICONS.clear}</button>` : ""}
        <button class="icon-btn" data-action="voice-search" aria-label="Buscar por voz">${ICONS.mic}</button>
      </div>
      ${recentHTML}
      <div id="search-results"></div>
    </div>`;
    const input = document.getElementById("search-input");
    if (input) {
      input.addEventListener("input", () => {
        state.searchQuery = input.value;
        scheduleSearch(false);
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          input.blur();
          scheduleSearch(true);
        }
      });
    }
    renderSearchResults();
  }

  function renderSearchResults() {
    const box = document.getElementById("search-results");
    if (!box) return;
    const q = state.searchQuery.trim();
    if (!q) {
      box.innerHTML = `<div class="state-box"><p>Escribe o usa el micrófono para buscar en tu proveedor activo.</p></div>`;
      return;
    }
    if (state.searchLoading) {
      box.innerHTML = `<div class="poster-grid">${"<div class='skeleton-card' style='flex:unset'></div>".repeat(6)}</div>`;
      return;
    }
    if (!state.searchResults.length) {
      box.innerHTML = `<div class="state-box"><p>No encontramos resultados para "<strong>${esc(q)}</strong>".</p></div>`;
      return;
    }
    box.innerHTML = `<p class="page-subtitle">Resultados para "${esc(q)}" · ${state.searchResults.length}</p>
      <div class="poster-grid">${state.searchResults.map((c, i) => cardHTML(c, { eager: i < 6 })).join("")}</div>`;
  }

  function scheduleSearch(immediate) {
    clearTimeout(searchDebounce);
    const run = async () => {
      const q = cleanVoiceQuery(state.searchQuery);
      if (!q) {
        state.searchResults = [];
        state.searchLoading = false;
        renderSearchResults();
        return;
      }
      const token = ++state.searchToken;
      state.searchLoading = true;
      renderSearchResults();
      try {
        let res = await API.search(q);
        if ((!res || !res.length)) {
          const reduced = stripStopwords(q);
          if (reduced && reduced !== q.toLowerCase()) res = await API.search(reduced);
        }
        if (token !== state.searchToken) return;
        state.searchResults = (state.kidsMode ? (res || []).filter((c) => c.isKids) : (res || []));
        if (state.searchResults.length && immediate) {
          state.recentSearches = [q, ...state.recentSearches.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
          writeJSON(STORAGE.recentSearches, state.recentSearches);
        }
      } catch (_) {
        if (token !== state.searchToken) return;
        state.searchResults = [];
      }
      state.searchLoading = false;
      renderSearchResults();
    };
    if (immediate) run();
    else searchDebounce = setTimeout(run, 280);
  }

  // ====== DETAIL MODAL / SHEET ======
  async function openDetail(card) {
    if (!card) return;
    previewEngine.stop();
    state.detailOpen = true;
    state.detailSubview = "detail";
    state.detailSeasonIdx = 0;
    state.detailData = card;
    detailContent.hidden = false;
    titleInfoContent.hidden = true;
    personContent.hidden = true;
    detailModal.hidden = false;
    document.body.style.overflow = "hidden";

    renderDetailBody(card, true);

    try {
      const full = await API.getProductionDetail(card.id, card.mediaType === "audio");
      if (!state.detailOpen || !state.detailData || String(state.detailData.id) !== String(card.id)) return;
      const merged = Object.assign({}, card, full || {});
      state.detailData = merged;
      registerCard(merged);
      renderDetailBody(merged, false);
      enrichDetailExtras(merged);
      if (merged.seasons?.length) {
        const saved = getProgress(merged.id);
        const allEps = merged.seasons.flatMap((s) => s.episodes || []);
        const targetEp = (saved?.episodeId && allEps.find((e) => String(e.episodeId) === String(saved.episodeId))) || allEps[0];
        if (targetEp && !targetEp.assetId && targetEp.videoNodeId) {
          API.getEpisodeAssetId(targetEp.videoNodeId).then((aid) => {
            if (aid) targetEp.assetId = aid;
          }).catch(() => {});
        }
      }
    } catch (_) {}
  }

  function renderDetailBody(detail, loading) {
    const k = registerCard(detail);
    const saved = getProgress(detail.id);
    const inList = isInMyList(detail);
    const imgSrc = detail.backdropUrl || detail.posterUrl || "";
    const meta = [];
    if (detail.brand) meta.push(`<span>${esc(detail.brand)}</span>`);
    if (detail.techSheet?.year) meta.push(`<span>${esc(detail.techSheet.year)}</span>`);
    if (detail.classification) meta.push(`<span class="chip">${esc(detail.classification)}</span>`);
    if (detail.duration) meta.push(`<span>${esc(detail.duration)}</span>`);

    const seasonsHTML = (detail.seasons && detail.seasons.length) ? `
      <div class="section-block">
        <div class="section-header-row">
          <h3 class="section-heading">Capítulos (${detail.seasons.reduce((a, s) => a + s.episodes.length, 0)})</h3>
          <button class="btn btn-ghost btn-sm" data-action="dl-season">${ICONS.download} Descargar temporada</button>
        </div>
        ${detail.seasons.length > 1 ? `<div class="filter-chips">${detail.seasons.map((s, si) =>
          `<button class="filter-chip${si === state.detailSeasonIdx ? " active" : ""}" data-action="detail-season" data-idx="${si}">${esc(s.title)}</button>`
        ).join("")}</div>` : ""}
        <div class="episode-list">
          ${(detail.seasons[state.detailSeasonIdx] || detail.seasons[0]).episodes.map((ep, ei) => {
            const isCur = saved && String(saved.episodeId) === String(ep.episodeId);
            const dv = dlBtnVisual(getDownloadEntry(detail.id, ep.episodeId), false);
            return `<div class="episode-row-wrap${isCur ? " current" : ""}">
              <button class="episode-row-main" data-action="play-episode" data-idx="${ei}">
                <div class="ep-thumb">${posterMarkup(ep.artworkUrl || imgSrc, ep.title, ei < 3)}</div>
                <div class="ep-info">
                  <div class="ep-title">${esc(ep.num ? `${ep.num}. ` : "")}${esc(ep.title)}</div>
                  ${ep.synopsis ? `<div class="ep-desc">${esc(ep.synopsis)}</div>` : (ep.duration ? `<div class="ep-desc">${esc(ep.duration)}</div>` : "")}
                </div>
              </button>
              <button class="ep-dl-btn ${dv.cls}" data-action="dl-ep" data-ep-id="${esc(ep.episodeId)}" data-idx="${ei}" aria-label="${esc(dv.title)}">${dv.html}</button>
            </div>`;
          }).join("")}
        </div>
      </div>` : "";

    const audiosHTML = (detail.audios && detail.audios.length) ? `
      <div class="section-block">
        <h3 class="section-heading">Episodios de audio (${detail.audios.length})</h3>
        <div class="episode-list">
          ${detail.audios.map((a, ai) => {
            const isCur = saved && String(saved.episodeId) === String(a.episodeId);
            const dv = dlBtnVisual(getDownloadEntry(detail.id, a.episodeId), false);
            return `<div class="episode-row-wrap${isCur ? " current" : ""}">
              <button class="episode-row-main" data-action="play-episode" data-idx="${ai}">
                <div class="ep-thumb">${posterMarkup(a.artworkUrl || detail.posterUrl, a.title, ai < 3)}</div>
                <div class="ep-info">
                  <div class="ep-title">${esc(a.title)}</div>
                  ${a.duration ? `<div class="ep-desc">${esc(a.duration)}</div>` : ""}
                </div>
              </button>
              <button class="ep-dl-btn ${dv.cls}" data-action="dl-ep" data-ep-id="${esc(a.episodeId)}" data-idx="${ai}" aria-label="${esc(dv.title)}">${dv.html}</button>
            </div>`;
          }).join("")}
        </div>
      </div>` : "";

    const isUnitaryDownloadable = Boolean(!detail.seasons?.length && (webDownloads
      ? !detail.isLive && (detail.videoAssetId || detail.streamUrl) : detail.videoAssetId));
    const mainDlVisual = isUnitaryDownloadable ? dlBtnVisual(getDownloadEntry(detail.id, ""), !webDownloads) : null;

    detailContent.innerHTML = `
      <div class="modal-hero">
        ${imgSrc ? `<img src="${esc(API.safeMediaUrl(imgSrc))}" alt="${esc(detail.title)}" />` : ""}
        <video id="modal-video" playsinline preload="none"></video>
        <div class="modal-hero-scrim"></div>
      </div>
      <div class="modal-body">
        <h2 class="modal-title">${esc(detail.title)}</h2>
        <div class="modal-meta" id="detail-meta-row">${meta.join(" · ")}</div>
        <div class="modal-actions">
          <button class="btn btn-primary btn-play-main" data-action="detail-play">
            ${ICONS.play} ${saved && !saved.completed && saved.positionMs > 5000 ? `Continuar ${formatMs(saved.positionMs)}` : "Reproducir"}
          </button>
          ${isUnitaryDownloadable ? `<button class="btn btn-ghost ${webDownloads ? "btn-icon" : ""} ${mainDlVisual.cls}" data-action="dl-main" aria-label="${esc(mainDlVisual.title)}" title="${esc(mainDlVisual.title)}">${mainDlVisual.html}</button>` : ""}
          ${detail.trailerAssetId ? `<button class="btn btn-secondary" data-action="detail-trailer">Ver tráiler</button>` : ""}
          <button class="btn btn-ghost btn-icon" data-action="toggle-list" data-card-key="${esc(k)}" aria-label="Mi Lista">
            ${inList ? ICONS.check : ICONS.plus}
          </button>
          <button class="btn btn-ghost btn-icon" data-action="detail-party" aria-label="Ver con amigos" title="Ver con amigos">${ICONS.friends}</button>
          ${!state.kidsMode && window.RTVC_WEB?.canDiscuss(detail.id) ? `<button class="btn btn-ghost btn-icon" data-action="detail-comments" aria-label="Comentarios" title="Comentarios">${ICONS.comment}</button>` : ""}
          <button class="btn btn-ghost btn-icon" data-action="share-title" aria-label="Compartir" title="Compartir">
            ${ICONS.share}
          </button>
        </div>
        ${state.kidsMode ? "" : `<div class="reactions-row">
          <button class="reaction-btn" data-reaction="like" aria-pressed="false" aria-label="Me gusta" title="Me gusta">${ICONS.thumbUp} <span class="reaction-label">Me gusta</span> <span class="reaction-count" hidden></span></button>
          <button class="reaction-btn" data-reaction="dislike" aria-pressed="false" aria-label="No me gusta" title="No me gusta">${ICONS.thumbDown} <span class="reaction-label">No me gusta</span> <span class="reaction-count" hidden></span></button>
          <button class="btn btn-ghost btn-sm" id="btn-more-info" data-action="open-info" hidden>Ver más información</button>
        </div>`}
        ${detail.synopsis ? `<p class="modal-synopsis${detail.synopsis.length > 260 ? " collapsed" : ""}" id="detail-syn">${esc(detail.synopsis)}</p>` : (loading ? `<p class="modal-synopsis">Cargando detalles…</p>` : "")}
        <div id="detail-sources-slot"></div>
        <div id="detail-cast-slot"></div>
        ${seasonsHTML}
        ${audiosHTML}
      </div>`;

    bindReactions(detail);
    const vEl = detailContent.querySelector("#modal-video");
    if (!web && vEl && detail.mediaType !== "audio") {
      previewEngine.play(vEl, detail, 600);
    }
  }

  function bindReactions(detail) {
    const key = cardKey(detail);
    const buttons = detailContent.querySelectorAll("[data-reaction]");
    const bridge = window.RTVC_WEB || window.AndroidMobile;
    const viewer = !state.kidsMode ? bridge?.getReactionMarker?.(String(detail.id)) : "";
    const canSync = viewer && bridge?.getSupabasePublishableKey?.();
    const hasPending = () => Object.prototype.hasOwnProperty.call(pendingReactions, key);
    const update = () => buttons.forEach((b) =>
      b.setAttribute("aria-pressed", String(state.reactions[key] === b.dataset.reaction))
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
      const req = (async () => {
        const write = hasPending();
        sentVote = pendingReactions[key];
        const marker = await viewer;
        if (!marker) return;
        const res = await API.syncTitleReaction(detail.id, marker, sentVote, write);
        if (!res) return;
        if (hasPending() && pendingReactions[key] === sentVote) {
          delete pendingReactions[key];
          writeJSON(STORAGE.pendingReactions, pendingReactions);
        }
        if (!hasPending()) setVote(res.vote);
        if (state.detailOpen && state.detailData && cardKey(state.detailData) === key) {
          detailContent.querySelectorAll("[data-reaction]").forEach((b) => {
            const c = b.querySelector(".reaction-count");
            if (c && Number.isSafeInteger(res[b.dataset.reaction])) {
              c.textContent = reactionFmt.format(res[b.dataset.reaction]);
              c.hidden = false;
            }
          });
        }
      })().finally(() => {
        reactionRequests.delete(key);
        if (hasPending() && pendingReactions[key] !== sentVote) sync();
      });
      reactionRequests.set(key, req);
    };
    buttons.forEach((b) => b.addEventListener("click", () => {
      const val = b.dataset.reaction;
      const vote = state.reactions[key] === val ? null : val;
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

  function openExternalUrl(url) {
    const clean = String(url || "").trim();
    if (!/^https?:\/\//i.test(clean)) return;
    if (!state.isOnline) {
      showToast("Sin conexión a internet");
      return;
    }
    if (window.AndroidMobile?.openExternalUrl) {
      window.AndroidMobile.openExternalUrl(clean);
    } else {
      window.open(clean, "_blank", "noopener,noreferrer");
    }
  }

  function resolveSourceUrl(label, detail, ext, src) {
    if (src?.url && /^https?:\/\//i.test(src.url)) return src.url;
    const pageField = (src?.fields || []).find(([, v]) => /^https?:\/\//i.test(String(v || "")));
    if (pageField) return String(pageField[1]);
    const key = String(label || "").toLowerCase();
    if (key.includes("wikipedia")) {
      const fromExt = (ext?.sourceDetails || []).find((s) => /wikipedia/i.test(s.label || "") && s.url);
      if (fromExt?.url) return fromExt.url;
      const t = ext?.wikiTitle || src?.articleTitle || detail?.title || "";
      if (t) return `https://es.wikipedia.org/wiki/${encodeURIComponent(t.replace(/\s+/g, "_"))}`;
    }
    if (key.includes("imdb") && /^tt\d+$/.test(ext?.imdbId || "")) {
      return `https://www.imdb.com/title/${ext.imdbId}/`;
    }
    if (key.includes("proveedor") || key.includes("andes")) {
      if (web && web.provider?.id === API.getActiveProvider?.()?.id &&
          /^[1-9]\d{0,8}$/.test(String(detail?.id))) {
        return new URL(`/titulo/${detail.id}`, web.backendOrigin || location.origin).href;
      }
      if (detail?.webUrl && /^https?:\/\//i.test(detail.webUrl)) return detail.webUrl;
      if (detail?.url && /^https?:\/\//i.test(detail.url)) return detail.url;
      return web ? "" : API.getActiveCmsBaseUrl?.() || "";
    }
    return "";
  }

  async function enrichDetailExtras(detail) {
    if (!state.detailOpen || state.detailData !== detail) return;
    if (detail.mediaType === "audio") return;
    try {
      const ext = await API.getExternalMetadata(detail);
      if (!state.detailOpen || state.detailData !== detail) return;
      detail._enriched = ext || {};
      const metaRow = document.getElementById("detail-meta-row");
      if (metaRow && ext) {
        if (ext.imdbRating) {
          if (/^tt\d+$/.test(ext.imdbId || "")) {
            metaRow.insertAdjacentHTML("beforeend", ` <button class="chip chip-imdb chip-link" data-action="open-external" data-url="https://www.imdb.com/title/${esc(ext.imdbId)}/">IMDb ${esc(ext.imdbRating)} ↗</button>`);
          } else {
            metaRow.insertAdjacentHTML("beforeend", ` <span class="chip chip-imdb">IMDb ${esc(ext.imdbRating)}</span>`);
          }
        }
        if (ext.year && !metaRow.textContent.includes(ext.year)) metaRow.insertAdjacentHTML("beforeend", ` · <span>${esc(ext.year)}</span>`);
      }

      const sources = [];
      if (detail.synopsis || detail.techSheet) {
        const provLabel = API.getActiveProvider?.()?.name || "Proveedor";
        sources.push({
          label: provLabel,
          url: resolveSourceUrl("proveedor", detail, ext, null),
          summary: detail.synopsis || "",
          fields: [
            ["Año", ext?.year || detail.techSheet?.year],
            ["País", ext?.country || detail.techSheet?.country],
            ["Premios", ext?.awards]
          ]
        });
      }
      if (ext?.wikiSummary) {
        sources.push({
          label: "Wikipedia",
          url: resolveSourceUrl("Wikipedia", detail, ext, null),
          summary: ext.wikiSummary,
          fields: []
        });
      }
      if (ext?.imdbId) {
        const imdbSrc = (ext.sourceDetails || []).find((s) => /imdb/i.test(s.label || ""));
        if (imdbSrc) {
          sources.push(Object.assign({}, imdbSrc, { url: resolveSourceUrl("IMDb", detail, ext, imdbSrc) }));
        }
      }
      const tvMazeSrc = (ext?.sourceDetails || []).find((s) => /tvmaze/i.test(s.label || ""));
      if (tvMazeSrc) {
        sources.push(Object.assign({}, tvMazeSrc, { url: resolveSourceUrl("TVMaze", detail, ext, tvMazeSrc) }));
      }
      const srcSlot = document.getElementById("detail-sources-slot");
      const renderSourceTabs = () => {
        if (!srcSlot || !sources.length) return;
        const tabs = `<div class="source-tabs" role="tablist">${sources.map((s, i) =>
          `<button class="btn btn-secondary btn-sm" role="tab" aria-selected="${i === 0}" data-src-idx="${i}">${esc(s.label)}</button>`
        ).join("")}</div>`;
        srcSlot.innerHTML = (web ? `<div class="source-tabs-bar">${tabs}<div id="source-active-link"></div></div>` : tabs) +
          '<div id="src-panel-body"></div>';
        const renderPanel = (idx) => {
          const s = sources[idx];
          const fields = (s.fields || []).filter(([, v]) => v);
          const url = resolveSourceUrl(s.label, detail, ext, s);
          if (web) srcSlot.querySelector("#source-active-link").innerHTML = url
            ? `<a class="source-ext-btn source-ext-icon" href="${esc(url)}" target="_blank" rel="noopener noreferrer"
                aria-label="Abrir en ${esc(s.label)}" title="Abrir en ${esc(s.label)}">${ICONS.external}</a>`
            : "";
          document.getElementById("src-panel-body").innerHTML =
            `${s.summary && idx > 0 ? `<p class="modal-synopsis">${esc(s.summary)}</p>` : ""}
             ${fields.length ? `<dl class="source-fields">${fields.map(([l, v]) => {
               const str = Array.isArray(v) ? v.join(", ") : String(v);
               const valHtml = /^https?:\/\//i.test(str)
                 ? `<button class="inline-ext-link" data-action="open-external" data-url="${esc(str)}">${esc(str)} ↗</button>`
                 : esc(str);
               return `<div><dt>${esc(l)}</dt><dd>${valHtml}</dd></div>`;
             }).join("")}</dl>` : ""}
             ${url && !web ? `<div class="source-link-row"><button class="source-ext-btn" data-action="open-external"
                  data-url="${esc(url)}">Abrir en ${esc(s.label)} ↗</button></div>` : ""}`;
        };
        renderPanel(0);
        srcSlot.querySelectorAll("[data-src-idx]").forEach((btn) => btn.addEventListener("click", () => {
          srcSlot.querySelectorAll("[data-src-idx]").forEach((b) => b.setAttribute("aria-selected", String(b === btn)));
          renderPanel(Number(btn.dataset.srcIdx));
        }));
      };
      renderSourceTabs();

      if (ext?.imdbId || ext?.wikidataId) {
        const isSeries = !detail.isUnitary && Boolean(detail.seasons?.length);
        API.getRottenTomatoes(ext.imdbId, ext.wikidataId, isSeries).then((rt) => {
          if (!rt || !state.detailOpen || state.detailData !== detail) return;
          detail._enriched.rt = rt;
          const rtUrl = resolveSourceUrl("Rotten Tomatoes", detail, ext, rt);
          const m = document.getElementById("detail-meta-row");
          if (m) {
            const rtFields = rt.fields || [];
            const critics = rtFields.find(([l]) => /cr[ií]tica|tomatometer/i.test(l))?.[1] || rt.critics || "";
            const audience = rtFields.find(([l]) => /p[uú]blico|audience|popcorn/i.test(l))?.[1] || rt.audience || "";
            if (critics) {
              m.insertAdjacentHTML("beforeend", rtUrl
                ? ` <button class="chip chip-rt chip-link" data-action="open-external" data-url="${esc(rtUrl)}">RT ${esc(critics)} ↗</button>`
                : ` <span class="chip chip-rt">RT ${esc(critics)}</span>`);
            }
            if (audience) {
              m.insertAdjacentHTML("beforeend", rtUrl
                ? ` <button class="chip chip-rt chip-link" data-action="open-external" data-url="${esc(rtUrl)}">Público ${esc(audience)} ↗</button>`
                : ` <span class="chip chip-rt">Público ${esc(audience)}</span>`);
            }
          }
          if (rt.label) {
            sources.push(Object.assign({}, rt, { url: rtUrl }));
            renderSourceTabs();
          }
        }).catch(() => {});
      }

      const moreBtn = document.getElementById("btn-more-info");
      if (moreBtn && (ext?.wikiTitle || ext?.wikiSummary || detail.synopsis)) {
        moreBtn.hidden = false;
      }

      // Cast & crew
      const dirs = ext?.directors?.length ? ext.directors : (detail.techSheet?.directors || []);
      const actors = ext?.castNames?.length ? ext.castNames : (detail.techSheet?.cast || []);
      if (dirs.length || actors.length) {
        const people = await API.enrichCastAndCrew(dirs, actors);
        if (!state.detailOpen || state.detailData !== detail) return;
        detail._enriched.castPeople = people || [];
        const castSlot = document.getElementById("detail-cast-slot");
        if (castSlot && people && people.length) {
          castSlot.innerHTML = `<div class="section-block">
            <h3 class="section-heading">Reparto y dirección</h3>
            <div class="cast-strip">${people.map((p, i) => `
              <button class="cast-card" data-action="open-person" data-idx="${i}">
                <div class="cast-avatar">${p.photoUrl ? `<img src="${esc(API.safeMediaUrl(p.photoUrl))}" alt="${esc(p.name)}" loading="lazy" onerror="this.parentElement.textContent='${esc(initials(p.name)).replace(/'/g, "")}'" />` : esc(initials(p.name))}</div>
                <div class="cast-name">${esc(p.name)}</div>
                <div class="cast-role">${esc(p.role || "Elenco")}</div>
              </button>`).join("")}
            </div>
          </div>`;
        }
      }
    } catch (_) {}
  }

  async function openInfoReader() {
    const detail = state.detailData;
    if (!detail) return;
    state.detailSubview = "info";
    detailContent.hidden = true;
    personContent.hidden = true;
    titleInfoContent.hidden = false;
    titleInfoContent.innerHTML = `<div class="subview-header">
        <button class="icon-btn" data-action="subview-back" aria-label="Volver">${ICONS.back}</button>
        <h2 class="modal-title" style="margin:0;font-size:20px">${esc(detail.title)}</h2>
      </div>
      <div class="reader-section"><p>Cargando información extendida…</p></div>`;
    let article = null;
    try {
      article = await API.getWikipediaArticle(detail._enriched?.wikiTitle || detail.title);
    } catch (_) {}
    if (state.detailSubview !== "info") return;
    const sections = [];
    if (detail.synopsis) sections.push({ heading: "Sinopsis", text: detail.synopsis });
    if (article?.sections?.length) {
      article.sections.forEach((s) => {
        const body = (s.blocks || []).map((b) => b.text).filter(Boolean).join("\n\n");
        if (body) sections.push({ heading: s.heading || "Contexto", text: body });
      });
    } else if (detail._enriched?.wikiSummary) {
      sections.push({ heading: "Wikipedia", text: detail._enriched.wikiSummary });
    }
    const ext = detail._enriched || {};
    const links = [];
    const wikiUrl = article?.url || resolveSourceUrl("Wikipedia", detail, ext, null);
    if (wikiUrl) links.push(["Wikipedia", wikiUrl]);
    const imdbUrl = resolveSourceUrl("IMDb", detail, ext, null);
    if (imdbUrl) links.push(["IMDb", imdbUrl]);
    if (ext.rt) {
      const rtUrl = resolveSourceUrl("Rotten Tomatoes", detail, ext, ext.rt);
      if (rtUrl) links.push(["Rotten Tomatoes", rtUrl]);
    }
    const provUrl = resolveSourceUrl("proveedor", detail, ext, null);
    if (provUrl) links.push([API.getActiveProvider?.()?.name || "Fuente", provUrl]);
    const linksHTML = links.length ? `<div class="reader-section"><h3>Enlaces externos</h3><div class="reader-links">${links.map(([label, url]) =>
      `<button class="source-ext-btn" data-action="open-external" data-url="${esc(url)}">${esc(label)} ↗</button>`
    ).join("")}</div></div>` : "";
    titleInfoContent.innerHTML = `<div class="subview-header">
        <button class="icon-btn" data-action="subview-back" aria-label="Volver">${ICONS.back}</button>
        <h2 class="modal-title" style="margin:0;font-size:20px">${esc(detail.title)}</h2>
      </div>
      ${sections.map((s) => `<div class="reader-section"><h3>${esc(s.heading)}</h3>${s.text.split("\n\n").map((p) => `<p>${esc(p)}</p>`).join("")}</div>`).join("") || `<p class="modal-synopsis">Sin información adicional disponible.</p>`}
      ${linksHTML}`;
    detailModal.querySelector(".modal-card").scrollTop = 0;
  }

  async function openPersonView(idx) {
    const people = state.detailData?._enriched?.castPeople || [];
    const person = people[idx];
    if (!person) return;
    state.detailSubview = "person";
    detailContent.hidden = true;
    titleInfoContent.hidden = true;
    personContent.hidden = false;
    personContent.innerHTML = `<div class="subview-header">
        <button class="icon-btn" data-action="subview-back" aria-label="Volver">${ICONS.back}</button>
        <h2 class="modal-title" style="margin:0;font-size:18px">Ficha de artista</h2>
      </div>
      <div class="person-hero">
        <div class="cast-avatar">${person.photoUrl ? `<img src="${esc(API.safeMediaUrl(person.photoUrl))}" alt="${esc(person.name)}" onerror="this.parentElement.textContent='${esc(initials(person.name)).replace(/'/g, "")}'" />` : esc(initials(person.name))}</div>
        <div>
          <h3 style="margin:0 0 4px;font-size:20px">${esc(person.name)}</h3>
          <div style="color:var(--cyan);font-size:13px;font-weight:700">${esc(person.role || "Elenco")}</div>
        </div>
      </div>
      <p class="modal-synopsis" id="person-bio">${esc(person.fullBio || person.bio || "Buscando biografía…")}</p>
      <div id="person-source" style="font-size:12px;color:var(--text-dim)"></div>`;
    try {
      const full = await API.enrichPerson(person.name);
      if (state.detailSubview !== "person") return;
      const bioEl = document.getElementById("person-bio");
      const srcEl = document.getElementById("person-source");
      if (full && bioEl) bioEl.textContent = full.fullBio || full.bio || person.bio || "Biografía no disponible.";
      if (full && srcEl) {
        const personLinks = [];
        const srcText = String(full.source || person.source || "");
        const encoded = encodeURIComponent(person.name.replace(/\s+/g, "_"));
        if (/wikipedia/i.test(srcText) || full.fullBio) {
          const isEn = /wikipedia\s*\(en\)/i.test(srcText) && !/wikipedia(?!\s*\(en\))/i.test(srcText);
          personLinks.push(["Wikipedia", `https://${isEn ? "en" : "es"}.wikipedia.org/wiki/${encoded}`]);
        }
        if (/wikidata/i.test(srcText)) {
          personLinks.push(["Wikidata", `https://www.wikidata.org/w/index.php?search=${encodeURIComponent(person.name)}`]);
        }
        personLinks.push(["IMDb", `https://www.imdb.com/find/?q=${encodeURIComponent(person.name)}`]);
        srcEl.innerHTML = `${srcText ? `<div style="margin-bottom:8px;">Fuentes: ${esc(srcText)}</div>` : ""}<div class="reader-links">${personLinks.map(([l, u]) =>
          `<button class="source-ext-btn" data-action="open-external" data-url="${esc(u)}">${esc(l)} ↗</button>`
        ).join("")}</div>`;
      }
    } catch (_) {}
  }

  function closeDetail() {
    previewEngine.stop();
    state.detailOpen = false;
    state.detailData = null;
    detailModal.hidden = true;
    document.body.style.overflow = "";
    if (state.tab === "inicio" && !state.homeSectionView) renderHero();
  }

  const canBrowseOffline = (tab) => web && (tab === "inicio" || tab === "milista" || (webDownloads && tab === "descargas"));

  function applyOfflineUiState(isOnline, opts = {}) {
    const prev = state.isOnline;
    state.isOnline = Boolean(isOnline);
    if (web) {
      document.documentElement.classList.toggle("web-offline", !state.isOnline);
      if (offlineBanner) offlineBanner.hidden = state.isOnline;
      if (offlineGoDl) offlineGoDl.hidden = !webDownloads || state.isOnline || state.tab === "descargas";
      if (!state.isOnline) {
        previewEngine.stop();
        if (!canBrowseOffline(state.tab)) switchTab("inicio");
      } else if (prev === false && state.tab === "inicio") renderHome(true);
      return;
    }
    document.body.classList.toggle("is-offline", !state.isOnline);
    if (offlineBanner) {
      offlineBanner.hidden = state.isOnline;
    }
    if (offlineGoDl) {
      offlineGoDl.hidden = state.tab === "descargas";
    }
    document.querySelectorAll(
      '.bnav-btn:not([data-tab="descargas"]), .rail-btn:not([data-tab="descargas"]), .topbar-actions .icon-btn'
    ).forEach((el) => {
      if (!state.isOnline) {
        el.setAttribute("aria-disabled", "true");
      } else {
        el.removeAttribute("aria-disabled");
      }
    });

    if (!state.isOnline) {
      previewEngine.stop();
      if (state.detailOpen) closeDetail();
      if (state.tab !== "descargas") {
        switchTab("descargas");
      } else {
        renderDownloads();
      }
      if (opts.notify && prev !== false) {
        showToast("Sin conexión · Solo están disponibles tus descargas");
      }
    } else if (prev === false) {
      if (opts.notify) showToast("Conexión restablecida");
      if (state.tab === "descargas") renderDownloads();
      else if (state.tab === "inicio") renderHome(true);
    }
  }

  // ====== NAVIGATION & EVENTS ======
  function switchTab(tab, opts = {}) {
    if (!state.isOnline && tab !== "descargas" && !canBrowseOffline(tab)) {
      showToast(web ? "Esta sección necesita conexión." : "Sin conexión · Solo están disponibles tus descargas");
      return;
    }
    if (state.kidsMode && ["peliculas", "series", "documentales"].includes(tab)) {
      tab = "infantil";
    }
    previewEngine.stop();
    if (tab !== "descargas") state.downloadsSeriesKey = null;
    state.homeSectionView = null;
    state.tab = tab;
    if (offlineGoDl) offlineGoDl.hidden = tab === "descargas";
    if (EXPLORE_CHIPS.some((c) => c.key === tab)) state.exploreCategory = tab;
    updateNavBadges();
    applyOfflineUiState(state.isOnline, { notify: false });
    renderDownloadProgressBar();
    window.scrollTo({ top: 0, behavior: "auto" });
    if (tab === "inicio") renderHome(Boolean(opts.force));
    else if (tab === "explorar") renderExplore(state.exploreCategory, true, Boolean(opts.force));
    else if (EXPLORE_CHIPS.some((c) => c.key === tab)) renderExplore(tab, false, Boolean(opts.force));
    else if (tab === "podcast") renderPodcast(Boolean(opts.force));
    else if (tab === "envivo") renderLive(Boolean(opts.force));
    else if (tab === "milista") renderMyList();
    else if (tab === "descargas") renderDownloads();
    else if (tab === "buscar") renderSearchView();
  }

  function toggleKidsMode() {
    state.kidsMode = !state.kidsMode;
    writeJSON(STORAGE.kids, state.kidsMode);
    state.heroIndex = 0;
    state.homeSectionView = null;
    state.lastHomeData = null;
    updateNavBadges();
    applyOfflineUiState(state.isOnline, { notify: false });
    showToast(state.kidsMode ? "Modo Niños activado" : "Modo Niños desactivado");
    switchTab("inicio", { force: true });
  }

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) {
      if (e.target === addonInstallModal) closeAddonConfirmModal();
      else if (e.target === providersModal) closeProvidersModal();
      else if (e.target === partyJoinModal) closePartyJoinModal();
      else if (e.target === dlLimitModal) closeDownloadLimitModal();
      else if (e.target === detailModal) closeDetail();
      return;
    }
    const action = btn.dataset.action;
    if (action === "open-card" && btn.tagName === "A") {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
    }
    if (!state.isOnline) {
      const blockedOffline =
        (action === "tab" && btn.dataset.tab !== "descargas" && !canBrowseOffline(btn.dataset.tab)) ||
        ["refresh", "voice-search", "hero-preview", "kids-toggle", "dl-resume", "dl-main", "dl-ep", "dl-season", "share-title", "detail-trailer", "explore-chip", "play-live", "hero-play", "open-card", "open-home-section", "home-section-explore"].includes(action);
      if (blockedOffline) {
        showToast("Sin conexión a internet");
        return;
      }
    }
    if (action === "tab") switchTab(btn.dataset.tab);
    else if (action === "explore-chip") {
      state.exploreCategory = btn.dataset.cat;
      renderExplore(state.exploreCategory, true);
    } else if (action === "refresh") {
      showToast("Actualizando catálogo…");
      API.clearCache?.();
      switchTab(state.tab, { force: true });
    } else if (action === "kids-toggle") toggleKidsMode();
    else if (action === "voice-search") {
      if (window.AndroidMobile?.startVoiceSearch) window.AndroidMobile.startVoiceSearch();
      else showToast("Búsqueda por voz solo disponible en Android.");
    } else if (action === "open-card") {
      const card = state.cardRegistry.get(btn.dataset.cardKey);
      if (card) openDetail(card);
    } else if (action === "open-home-section") {
      openHomeSection(btn.dataset.sectionType, btn.dataset.sectionKey);
    } else if (action === "home-section-back") {
      closeHomeSection();
    } else if (action === "home-section-filter") {
      if (state.homeSectionView) {
        state.homeSectionView.filterCat = btn.dataset.cat || "all";
        renderHomeSectionView();
      }
    } else if (action === "home-section-explore") {
      const cat = btn.dataset.cat;
      if (cat) {
        state.homeSectionView = null;
        state.exploreCategory = cat;
        switchTab("explorar");
      }
    } else if (action === "hero-play") {
      const card = state.cardRegistry.get(btn.dataset.cardKey);
      if (card) openDetail(card).then(() => playFromDetail(state.detailData || card));
    } else if (action === "hero-preview") {
      const card = state.cardRegistry.get(btn.dataset.cardKey);
      const hero = btn.closest(".hero");
      if (previewEngine.videoEl === hero?.querySelector(".hero-video")) previewEngine.stop();
      else if (card && hero) playHeroPreview(hero, card);
    } else if (action === "hero-prev" || action === "hero-next") {
      if (state.heroItems.length > 1 || state.heroPool.length > state.heroItems.length) {
        advanceHero(action === "hero-next" ? 1 : -1);
      }
    } else if (action === "row-scroll") {
      const track = btn.closest(".row-carousel")?.querySelector(".row-track");
      if (track) {
        const dir = Number(btn.dataset.dir) || 1;
        track.scrollBy({ left: dir * Math.max(240, Math.round(track.clientWidth * 0.82)), behavior: "smooth" });
      }
    } else if (action === "hero-dot") {
      const nextIdx = Number(btn.dataset.idx) || 0;
      if (nextIdx !== state.heroIndex) {
        const dir = nextIdx > state.heroIndex ? 1 : -1;
        const restoreFocus = btn.matches(":focus-visible");
        state.heroIndex = nextIdx;
        renderHero({ animate: true, dir });
        if (restoreFocus) appContent.querySelector('.hero-dot[aria-current="true"]')?.focus({ preventScroll: true });
      }
    } else if (action === "toggle-mute") {
      state.previewMuted = !state.previewMuted;
      writeJSON(STORAGE.previewMuted, state.previewMuted);
      if (!state.previewMuted && previewEngine.lastCard && previewEngine.videoEl && !previewEngine.activeHasAudio) {
        previewEngine.play(previewEngine.videoEl, previewEngine.lastCard, 50);
      } else if (previewEngine.videoEl) {
        previewEngine.videoEl.muted = previewEngine.activeHasAudio ? state.previewMuted : true;
      }
      btn.innerHTML = state.previewMuted ? ICONS.mute : ICONS.sound;
    } else if (action === "toggle-list") {
      const card = state.cardRegistry.get(btn.dataset.cardKey);
      if (card) {
        const added = toggleMyList(card);
        btn.innerHTML = added ? ICONS.check : ICONS.plus;
        const label = added ? "Quitar de Mi Lista" : "Agregar a Mi Lista";
        btn.setAttribute("aria-label", label);
        btn.title = label;
      }
    } else if (action === "play-live") {
      playLiveChannel(state.liveChannels[Number(btn.dataset.idx)]);
    } else if (action === "detail-play") {
      playFromDetail(state.detailData);
    } else if (action === "detail-party") {
      startWatchPartyFromDetail(state.detailData);
    } else if (action === "open-party-modal") {
      openPartyJoinModal();
    } else if (action === "party-join-submit") {
      submitPartyJoin();
    } else if (action === "detail-comments") {
      if (state.detailData && !state.kidsMode) window.RTVC_WEB?.openTitleComments(state.detailData);
    } else if (action === "detail-trailer") {
      playTrailer(state.detailData);
    } else if (action === "detail-season") {
      state.detailSeasonIdx = Number(btn.dataset.idx) || 0;
      renderDetailBody(state.detailData, false);
    } else if (action === "play-episode") {
      playFromDetail(state.detailData, Number(btn.dataset.idx), state.detailSeasonIdx);
    } else if (action === "dl-main" && state.detailData) {
      const d = state.detailData;
      handleDownloadToggle({
        itemId: String(d.id),
        episodeId: "",
        title: d.title,
        subtitle: d.brand || d.category || "",
        artworkUrl: d.backdropUrl || d.posterUrl || "",
        mediaType: d.mediaType === "audio" ? "audio" : "video",
        isLive: Boolean(d.isLive),
        streamUrl: d.streamUrl || "",
        assetId: d.videoAssetId || "",
        baseUrlHls: d.baseUrlHls || API.getBaseUrlHls(),
        cmsBaseUrl: d.cmsBaseUrl || API.getActiveCmsBaseUrl?.() || "",
        duration: d.duration || "",
        synopsis: d.synopsis || "",
        year: d._enriched?.year || d.techSheet?.year || "",
        isKids: Boolean(d.isKids)
      });
    } else if (action === "dl-ep" && state.detailData) {
      const d = state.detailData;
      const idx = Number(btn.dataset.idx);
      if (d.seasons?.length) {
        const s = d.seasons[state.detailSeasonIdx] || d.seasons[0];
        const ep = s.episodes[idx];
        if (ep) {
          handleDownloadToggle({
            itemId: String(d.id),
            episodeId: String(ep.episodeId),
            title: d.title,
            episodeTitle: ep.title,
            episodeNumber: String(ep.num || idx + 1),
            seasonId: String(state.detailSeasonIdx),
            seasonTitle: s.title,
            subtitle: [s.title, ep.title].filter(Boolean).join(" · "),
            artworkUrl: ep.artworkUrl || d.backdropUrl || d.posterUrl || "",
            mediaType: "video",
            isLive: false,
            videoNodeId: String(ep.videoNodeId || ep.episodeId),
            assetId: ep.assetId || "",
            streamUrl: ep.streamUrl || "",
            baseUrlHls: d.baseUrlHls || API.getBaseUrlHls(),
            duration: ep.duration || "",
            synopsis: ep.synopsis || d.synopsis || "",
            year: d._enriched?.year || d.techSheet?.year || "",
            isKids: Boolean(d.isKids)
          });
        }
      } else if (d.audios?.length) {
        const a = d.audios[idx];
        if (a) {
          handleDownloadToggle({
            itemId: String(d.id),
            episodeId: String(a.episodeId),
            title: d.title,
            episodeTitle: a.title,
            subtitle: a.title,
            artworkUrl: a.artworkUrl || d.posterUrl || "",
            mediaType: "audio",
            isLive: false,
            streamUrl: a.streamUrl || "",
            duration: a.duration || "",
            isKids: Boolean(d.isKids)
          });
        }
      }
    } else if (action === "dl-season" && state.detailData?.seasons?.length) {
      const d = state.detailData;
      const s = d.seasons[state.detailSeasonIdx] || d.seasons[0];
      const batch = s.episodes.filter((ep) => !getDownloadEntry(d.id, ep.episodeId)).map((ep, ei) => ({
        itemId: String(d.id),
        episodeId: String(ep.episodeId),
        title: d.title,
        episodeTitle: ep.title,
        episodeNumber: String(ep.num || ei + 1),
        seasonId: String(state.detailSeasonIdx),
        seasonTitle: s.title,
        subtitle: [s.title, ep.title].filter(Boolean).join(" · "),
        artworkUrl: ep.artworkUrl || d.backdropUrl || d.posterUrl || "",
        mediaType: "video",
        isLive: false,
        videoNodeId: String(ep.videoNodeId || ep.episodeId),
        assetId: ep.assetId || "",
        streamUrl: ep.streamUrl || "",
        baseUrlHls: d.baseUrlHls || API.getBaseUrlHls(),
        cmsBaseUrl: d.cmsBaseUrl || API.getActiveCmsBaseUrl?.() || "",
        duration: ep.duration || "",
        synopsis: ep.synopsis || d.synopsis || "",
        year: d._enriched?.year || d.techSheet?.year || "",
        isKids: Boolean(d.isKids)
      }));
      if (!batch.length) showToast("Todos los capítulos ya están descargados o en cola.");
      else if (state.downloads.limitReached) {
        showToast(`Límite de descargas alcanzado (${formatLimitBytes(state.downloads.limitBytes)}).`);
        openDownloadLimitModal();
      } else if (downloadBridge?.downloadBatch) {
        const accepted = downloadBridge.downloadBatch(JSON.stringify(batch));
        if (accepted === -1) {
          showToast(`Límite de descargas alcanzado (${formatLimitBytes(state.downloads.limitBytes)}).`);
          openDownloadLimitModal();
        } else {
          showToast(`Descargando ${accepted || batch.length} capítulos dentro de la app…`);
        }
      }
    } else if (action === "play-download") {
      playDownloadedEntry(btn.dataset.dlId);
    } else if (action === "dl-open-series") {
      state.downloadsSeriesKey = btn.dataset.seriesKey || null;
      window.scrollTo({ top: 0, behavior: "auto" });
      renderDownloads();
    } else if (action === "dl-series-back") {
      state.downloadsSeriesKey = null;
      window.scrollTo({ top: 0, behavior: "auto" });
      renderDownloads();
    } else if (action === "dl-remove-series") {
      const key = btn.dataset.seriesKey;
      const toRemove = (state.downloads.items || []).filter(
        (it) => it.episodeId && it.mediaType !== "audio" && downloadSeriesKey(it) === key
      );
      toRemove.forEach((it) => downloadBridge?.removeDownload?.(it.downloadId));
      state.downloadsSeriesKey = null;
      showToast("Serie eliminada de descargas");
    } else if (action === "dl-pause") {
      downloadBridge?.pauseDownload?.(btn.dataset.dlId);
    } else if (action === "dl-resume") {
      const ok = downloadBridge?.resumeDownload?.(btn.dataset.dlId);
      if (ok === false) {
        showToast(`Límite de descargas alcanzado (${formatLimitBytes(state.downloads.limitBytes)}).`);
        openDownloadLimitModal();
      }
    } else if (action === "dl-open-limit") {
      openDownloadLimitModal();
    } else if (action === "dl-limit-preset") {
      state.dlLimitDraftGb = clampLimitGb(btn.dataset.gb);
      renderDownloadLimitModal();
    } else if (action === "dl-limit-save") {
      const draftGb = clampLimitGb(state.dlLimitDraftGb);
      const bytes = Math.round(draftGb * 1024 * 1024 * 1024);
      downloadBridge?.setDownloadLimitBytes?.(bytes);
      closeDownloadLimitModal();
      showToast(`Límite de descargas: ${formatLimitBytes(bytes)}`);
    } else if (action === "dl-remove") {
      downloadBridge?.removeDownload?.(btn.dataset.dlId);
      showToast("Descarga eliminada");
    } else if (action === "open-providers") {
      openProvidersModal();
    } else if (action === "prov-add-new") {
      closeProvidersModal();
      openOnboarding(4);
    } else if (action === "prov-use") {
      API.setActiveProvider(btn.dataset.provId);
      closeProvidersModal();
      showToast("Proveedor actualizado");
      switchTab("inicio", { force: true });
    } else if (action === "prov-delete") {
      API.removeProvider(btn.dataset.provId);
      if (!API.getActiveProvider()) {
        closeProvidersModal();
        openOnboarding(4);
      } else {
        renderProvidersModal();
        switchTab("inicio", { force: true });
      }
    } else if (action === "prov-add-demo") {
      const demo = API.createDemoProvider();
      API.addProvider(demo, { activate: true, termsAccepted: true });
      closeProvidersModal();
      closeOnboarding();
      showToast("Catálogo libre activado");
      switchTab("inicio", { force: true });
    } else if (action === "ob-next") {
      obState.step = Math.min(4, obState.step + 1);
      obState.error = "";
      renderOnboarding();
    } else if (action === "ob-prev") {
      if (obState.step > 1 && obState.allowBack) {
        obState.step = Math.max(1, obState.step - 1);
        obState.error = "";
        renderOnboarding();
      } else if (!obState.allowBack) {
        closeOnboarding();
      }
    } else if (action === "ob-accept-terms") {
      if (!obState.termsChecked) {
        obState.error = "Debes aceptar los Términos y Condiciones para continuar.";
        renderOnboarding();
        return;
      }
      const st = API.getProviderState();
      st.termsAccepted = true;
      API.saveProviderState(st);
      obState.step = 4;
      obState.error = "";
      renderOnboarding();
    } else if (action === "ob-open-portal") {
      const portalUrl = window.AndroidMobile?.getAddonPortalUrl?.() || "";
      if (portalUrl) {
        const sep = portalUrl.includes("?") ? "&" : "?";
        openExternalUrl(portalUrl.includes("target=") ? portalUrl : `${portalUrl}${sep}target=mobile`);
      } else {
        showToast("Configurador web no disponible en este entorno.");
      }
    } else if (action === "ob-connect") {
      handleOnboardingConnect();
    } else if (action === "addon-confirm-install") {
      const prov = pendingAddonState.provider;
      if (!prov) return;
      if (!API.getProviderState().termsAccepted && !pendingAddonState.termsChecked) {
        pendingAddonState.error = "Debes aceptar los Términos y Condiciones para instalar este complemento.";
        renderAddonConfirmModal();
        return;
      }
      API.addProvider(prov, { activate: true, termsAccepted: true });
      closeAddonConfirmModal();
      closeOnboarding();
      showToast(`Complemento instalado: ${prov.name}`);
      switchTab("inicio", { force: true });
    } else if (action === "ob-cancel") {
      closeOnboarding();
    } else if (action === "dl-clear-all") {
      downloadBridge?.clearAllDownloads?.();
      showToast("Todas las descargas eliminadas");
    } else if (action === "share-title" && state.detailData) {
      const d = state.detailData;
      const message = `Mira "${d.title}" en Open RTV Colombia`;
      if (window.RTVC_WEB) window.RTVC_WEB.shareTitle(d.title, message, String(d.id));
      else window.AndroidMobile?.shareTitle?.(d.title, message);
    } else if (action === "open-info") openInfoReader();
    else if (action === "open-external") openExternalUrl(btn.dataset.url);
    else if (action === "open-person") openPersonView(Number(btn.dataset.idx));
    else if (action === "subview-back") {
      state.detailSubview = "detail";
      titleInfoContent.hidden = true;
      personContent.hidden = true;
      detailContent.hidden = false;
    } else if (action === "recent-search") {
      state.searchQuery = btn.dataset.q || "";
      renderSearchView();
      scheduleSearch(true);
    } else if (action === "clear-search") {
      state.searchQuery = "";
      state.searchResults = [];
      renderSearchView();
      document.getElementById("search-input")?.focus();
    }
  });

  detailClose.addEventListener("click", closeDetail);
  if (dlLimitClose) dlLimitClose.addEventListener("click", closeDownloadLimitModal);
  if (providersClose) providersClose.addEventListener("click", closeProvidersModal);
  if (partyJoinClose) partyJoinClose.addEventListener("click", closePartyJoinModal);
  if (addonInstallClose) addonInstallClose.addEventListener("click", closeAddonConfirmModal);

  // ====== STREMIO-STYLE ADDON INSTALL CONFIRMATION ======
  const pendingAddonState = { open: false, loading: false, error: "", provider: null, termsChecked: false };

  function closeAddonConfirmModal() {
    if (!addonInstallModal) return;
    pendingAddonState.open = false;
    pendingAddonState.loading = false;
    pendingAddonState.provider = null;
    pendingAddonState.error = "";
    addonInstallModal.hidden = true;
    if (!state.detailOpen && !state.dlLimitOpen && !state.providersOpen && !obState.open) {
      document.body.style.overflow = "";
    }
  }

  function renderAddonConfirmModal() {
    if (!addonInstallContent) return;
    if (pendingAddonState.loading) {
      addonInstallContent.innerHTML = `
        <div style="text-align:center;padding:24px 8px;">
          <div class="spinner" style="margin:0 auto 14px;"></div>
          <h2 class="modal-title" style="margin:0 0 6px;font-size:19px;">Leyendo complemento…</h2>
          <p class="dl-privacy-sub" style="margin:0;">Verificando el manifiesto externo de forma segura.</p>
        </div>`;
      return;
    }
    if (pendingAddonState.error && !pendingAddonState.provider) {
      addonInstallContent.innerHTML = `
        <div class="dl-limit-header">
          <h2 class="modal-title" style="margin:0;font-size:20px;">No se pudo instalar</h2>
        </div>
        <div class="ob-error" style="margin-bottom:14px;">${esc(pendingAddonState.error)}</div>
        <button type="button" class="btn btn-primary" style="width:100%;" data-action="addon-close-dummy" onclick="document.getElementById('addon-install-close').click()">Cerrar</button>`;
      return;
    }
    const p = pendingAddonState.provider;
    if (!p) return;
    const needTerms = !API.getProviderState().termsAccepted;
    const modLabels = { movies: "Películas", series: "Series", live: "En Vivo", podcast: "Pódcast", kids: "Infantil" };
    const enabledMods = p.modules
      ? Object.entries(p.modules).filter(([, v]) => Boolean(v)).map(([k]) => modLabels[k]).filter(Boolean)
      : [];
    const hostLine = p.baseUrl || p.url || "";
    const liveCount = (Array.isArray(p.liveTermIds) ? p.liveTermIds.length : 0) + (Array.isArray(p.extraLive) ? p.extraLive.length : 0);
    addonInstallContent.innerHTML = `
      <div class="dl-limit-header">
        <h2 class="modal-title" style="margin:0;font-size:20px;">Instalar complemento</h2>
        <p class="dl-privacy-sub" style="margin:4px 0 0;">Confirma los datos antes de activarlo en Open RTV Colombia.</p>
      </div>
      <div class="addon-confirm-box">
        <div class="prov-name">${esc(p.name)} <span class="prov-badge">v${esc(p.version || "1.0.0")}</span></div>
        ${p.description ? `<p class="dl-privacy-sub" style="margin:6px 0 0;line-height:1.45;">${esc(p.description)}</p>` : ""}
        <div class="addon-confirm-meta">
          <span><strong>Tipo:</strong> ${esc(providerTypeLabel(p.type))}</span>
          ${hostLine ? `<span><strong>Origen:</strong> ${esc(hostLine)}</span>` : ""}
          ${liveCount > 0 ? `<span><strong>Canales en vivo:</strong> ${liveCount} señales configuradas</span>` : ""}
          ${enabledMods.length ? `<span><strong>Módulos:</strong> ${esc(enabledMods.join(" · "))}</span>` : ""}
        </div>
      </div>
      ${needTerms ? `<label class="ob-check-row" style="margin-bottom:12px;">
        <input type="checkbox" id="addon-terms-checkbox" ${pendingAddonState.termsChecked ? "checked" : ""} />
        <span>Acepto los Términos y declaro tener derecho a usar esta fuente.</span>
      </label>` : ""}
      ${pendingAddonState.error ? `<div class="ob-error" style="margin-bottom:12px;">${esc(pendingAddonState.error)}</div>` : ""}
      <button type="button" class="btn btn-primary" style="width:100%;" data-action="addon-confirm-install">⚡ Instalar y activar</button>`;

    const chk = document.getElementById("addon-terms-checkbox");
    if (chk) {
      chk.addEventListener("change", () => {
        pendingAddonState.termsChecked = chk.checked;
        pendingAddonState.error = "";
      });
    }
  }

  async function handleAddonDeepLink(payload) {
    if (!addonInstallModal || !payload) return;
    pendingAddonState.open = true;
    pendingAddonState.termsChecked = Boolean(API.getProviderState().termsAccepted);
    pendingAddonState.error = "";
    pendingAddonState.provider = null;
    addonInstallModal.hidden = false;
    document.body.style.overflow = "hidden";

    if (payload.config) {
      pendingAddonState.loading = false;
      const decoded = API.decodeAddonConfig(payload.config);
      if (!decoded || !decoded.ok || !decoded.provider) {
        pendingAddonState.error = (decoded && decoded.error) || "Configuración de complemento inválida.";
      } else {
        pendingAddonState.provider = decoded.provider;
      }
      renderAddonConfirmModal();
      return;
    }

    if (payload.manifest) {
      pendingAddonState.loading = true;
      renderAddonConfirmModal();
      try {
        const res = await API.probeProvider(payload.manifest, payload.name || "");
        pendingAddonState.loading = false;
        if (!res || !res.ok || !res.provider) {
          pendingAddonState.error = (res && res.error) || "No se pudo leer el manifiesto.";
        } else {
          pendingAddonState.provider = res.provider;
        }
      } catch (_) {
        pendingAddonState.loading = false;
        pendingAddonState.error = "Error de red al descargar el manifiesto del complemento.";
      }
      renderAddonConfirmModal();
    }
  }

  // ====== 4-STEP ONBOARDING WIZARD & PROVIDER MANAGER ======
  const obState = { open: false, step: 1, termsChecked: false, busy: false, error: "", url: "", name: "", allowBack: true };

  function providerTypeLabel(type) {
    if (type === "drupal_vod") return "Catálogo CMS";
    if (type === "m3u") return "Lista M3U / IPTV";
    if (type === "json_catalog") return "Catálogo JSON";
    if (type === "demo_cc") return "Creative Commons";
    return "Fuente externa";
  }

  function openOnboarding(startStep) {
    if (!onboardingOverlay) return;
    const pState = API.getProviderState();
    obState.open = true;
    obState.step = startStep || (pState.termsAccepted ? 4 : 1);
    obState.allowBack = startStep !== 4 || !pState.providers.length;
    obState.termsChecked = Boolean(pState.termsAccepted);
    obState.busy = false;
    obState.error = "";
    onboardingOverlay.hidden = false;
    document.body.style.overflow = "hidden";
    renderOnboarding();
  }

  function closeOnboarding() {
    if (!onboardingOverlay) return;
    obState.open = false;
    onboardingOverlay.hidden = true;
    if (!state.detailOpen && !state.dlLimitOpen && !state.providersOpen) {
      document.body.style.overflow = "";
    }
  }

  function renderOnboarding() {
    if (!onboardingCard) return;
    const dots = [1, 2, 3, 4].map((s) =>
      `<span class="ob-dot${s === obState.step ? " active" : (s < obState.step ? " done" : "")}"></span>`
    ).join("");

    let body = "";
    if (obState.step === 1) {
      body = `
        <div class="ob-hero-icon"><img src="assets/openrtv-icon.svg" alt="Open RTV Colombia" /></div>
        <h1 class="ob-title">Bienvenido a Open<span style="color:var(--cyan);font-weight:500;">RTV</span> Colombia</h1>
        <p class="ob-text">Radio, TV y Memoria en un reproductor moderno e independiente. Sin cuentas, rápido y diseñado para móvil, tablet y TV.</p>
        <div class="ob-actions">
          <button type="button" class="btn btn-primary ob-btn-full" data-action="ob-next">Siguiente ${ICONS.chevronRight}</button>
        </div>`;
    } else if (obState.step === 2) {
      body = `
        <h2 class="ob-title" style="font-size:24px;">Complementos modulares</h2>
        <p class="ob-text">Open RTV Colombia no incluye catálogos de terceros preinstalados. Agrega únicamente los complementos externos a los que tengas acceso legal.</p>
        <div class="ob-features">
          <div class="ob-feature">
            <span class="ob-feature-dot">1</span>
            <div><strong>Configuración web en un toque</strong><div class="ob-feature-sub">Abre el configurador web, elige tu fuente y vuelve automáticamente con <code>openrtv://</code>.</div></div>
          </div>
          <div class="ob-feature">
            <span class="ob-feature-dot">2</span>
            <div><strong>Descargas privadas (hasta 12 GB)</strong><div class="ob-feature-sub">Guarda títulos dentro de la app con control de cuota y reproducción sin conexión.</div></div>
          </div>
          <div class="ob-feature">
            <span class="ob-feature-dot">3</span>
            <div><strong>Chromecast, AirPlay y PiP</strong><div class="ob-feature-sub">Transmite a tu televisor y sigue escuchando o viendo en segundo plano.</div></div>
          </div>
        </div>
        <div class="ob-actions">
          <button type="button" class="btn btn-ghost" data-action="ob-prev">${ICONS.back} Atrás</button>
          <button type="button" class="btn btn-primary" style="flex:1;" data-action="ob-next">Siguiente ${ICONS.chevronRight}</button>
        </div>`;
    } else if (obState.step === 3) {
      body = `
        <h2 class="ob-title" style="font-size:24px;">Términos y condiciones</h2>
        <div class="ob-terms-box">
          <p><strong>1. Reproductor independiente.</strong> Open RTV Colombia es exclusivamente una aplicación de reproducción multimedia. No aloja, almacena, vende ni redistribuye contenido protegido por derechos de autor.</p>
          <p><strong>2. Responsabilidad de las fuentes.</strong> El usuario es el único responsable del complemento, URL o servidor que decida añadir. Al continuar, declaras contar con el derecho o autorización necesaria para reproducir el contenido de las fuentes que agregues.</p>
          <p><strong>3. Descargas privadas.</strong> La función sin conexión almacena los archivos temporalmente dentro del espacio privado de la aplicación para uso personal y no exportable.</p>
          <p><strong>4. Uso bajo tu responsabilidad.</strong> Open RTV Colombia no mantiene afiliación comercial con los proveedores externos que el usuario configure.</p>
        </div>
        <label class="ob-check-row">
          <input type="checkbox" id="ob-terms-checkbox" ${obState.termsChecked ? "checked" : ""} />
          <span>He leído y acepto los Términos y Condiciones de uso.</span>
        </label>
        ${obState.error ? `<div class="ob-error">${esc(obState.error)}</div>` : ""}
        <div class="ob-actions">
          <button type="button" class="btn btn-ghost" data-action="ob-prev">${ICONS.back} Atrás</button>
          <button type="button" class="btn btn-primary" id="ob-accept-btn" style="flex:1;" data-action="ob-accept-terms" ${obState.termsChecked ? "" : "disabled"}>Aceptar y continuar ${ICONS.chevronRight}</button>
        </div>`;
    } else {
      const hasExisting = Boolean(API.getProviderState().providers.length);
      body = `
        <h2 class="ob-title" style="font-size:24px;">Configurar complementos</h2>
        <p class="ob-text">En la página web elige tu configuración y toca «Instalar en Open RTV Colombia» para volver aquí automáticamente.</p>
        <div class="ob-actions" style="flex-direction:column;">
          <button type="button" class="btn btn-primary ob-btn-full" data-action="ob-open-portal">
            Abrir configurador web ↗
          </button>
          <button type="button" class="btn btn-secondary ob-btn-full" data-action="prov-add-demo" ${obState.busy ? "disabled" : ""}>
            Usar catálogo libre (Creative Commons)
          </button>
        </div>
        <details class="ob-manual-details"${obState.url || obState.error ? " open" : ""}>
          <summary>O pega una URL de manifiesto / proveedor</summary>
          <div class="ob-form" style="margin-top:10px;">
            <label class="ob-label" for="ob-url-input">URL HTTPS (manifiesto JSON, CMS o M3U)</label>
            <input id="ob-url-input" class="ob-input" type="url" inputmode="url" autocapitalize="none" autocorrect="off" placeholder="https://servidor.ejemplo.com" value="${esc(obState.url)}" ${obState.busy ? "disabled" : ""} />
            <label class="ob-label" for="ob-name-input">Nombre (opcional)</label>
            <input id="ob-name-input" class="ob-input" type="text" placeholder="Ej. Mi complemento" value="${esc(obState.name)}" ${obState.busy ? "disabled" : ""} />
            <button type="button" class="btn btn-secondary ob-btn-full" style="margin-top:4px;" data-action="ob-connect" ${obState.busy ? "disabled" : ""}>
              ${obState.busy ? "Verificando…" : "Verificar y conectar"}
            </button>
          </div>
        </details>
        ${obState.error ? `<div class="ob-error">${esc(obState.error)}</div>` : ""}
        <div style="display:flex;gap:8px;width:100%;">
          ${hasExisting ? `<button type="button" class="btn btn-ghost ob-btn-full" data-action="ob-cancel" ${obState.busy ? "disabled" : ""}>Cancelar</button>` : `<button type="button" class="btn btn-ghost ob-btn-full" data-action="ob-prev" ${obState.busy ? "disabled" : ""}>${ICONS.back} Atrás</button>`}
        </div>`;
    }

    onboardingCard.innerHTML = `<div class="ob-dots">${dots}</div>${body}`;
    const chk = document.getElementById("ob-terms-checkbox");
    if (chk) {
      chk.addEventListener("change", () => {
        obState.termsChecked = chk.checked;
        obState.error = "";
        const btnAccept = document.getElementById("ob-accept-btn");
        if (btnAccept) btnAccept.disabled = !chk.checked;
      });
    }
    const urlEl = document.getElementById("ob-url-input");
    if (urlEl) urlEl.addEventListener("input", () => { obState.url = urlEl.value; });
    const nameEl = document.getElementById("ob-name-input");
    if (nameEl) nameEl.addEventListener("input", () => { obState.name = nameEl.value; });
  }

  async function handleOnboardingConnect() {
    const urlEl = document.getElementById("ob-url-input");
    const nameEl = document.getElementById("ob-name-input");
    obState.url = (urlEl ? urlEl.value : obState.url).trim();
    obState.name = (nameEl ? nameEl.value : obState.name).trim();
    if (!obState.url) {
      obState.error = "Ingresa una URL HTTPS válida o un enlace openrtv://.";
      renderOnboarding();
      return;
    }
    const deepPayload = API.parseOpenRtvUri?.(obState.url);
    if (deepPayload) {
      obState.url = "";
      obState.name = "";
      closeOnboarding();
      handleAddonDeepLink(deepPayload);
      return;
    }
    obState.busy = true;
    obState.error = "";
    renderOnboarding();
    try {
      const res = await API.probeProvider(obState.url, obState.name);
      obState.busy = false;
      if (!res || !res.ok || !res.provider) {
        obState.error = (res && res.error) || "No se pudo conectar con esa URL.";
        renderOnboarding();
        return;
      }
      API.addProvider(res.provider, { activate: true, termsAccepted: true });
      obState.url = "";
      obState.name = "";
      closeOnboarding();
      showToast(`Proveedor conectado: ${res.provider.name}`);
      switchTab("inicio", { force: true });
    } catch (_) {
      obState.busy = false;
      obState.error = "Error de red al verificar el proveedor. Revisa tu conexión e intenta de nuevo.";
      renderOnboarding();
    }
  }

  function openProvidersModal() {
    if (!providersModal) return;
    state.providersOpen = true;
    providersModal.hidden = false;
    document.body.style.overflow = "hidden";
    renderProvidersModal();
  }

  function closeProvidersModal() {
    if (!providersModal) return;
    state.providersOpen = false;
    providersModal.hidden = true;
    if (!state.detailOpen && !state.dlLimitOpen && !obState.open) {
      document.body.style.overflow = "";
    }
  }

  function renderProvidersModal() {
    if (!providersContent) return;
    const st = API.getProviderState();
    const hasDemo = st.providers.some((p) => p && p.type === "demo_cc");
    providersContent.innerHTML = `
      <div class="dl-limit-header">
        <h2 class="modal-title" style="margin:0;font-size:20px">Proveedores</h2>
        <p class="dl-privacy-sub" style="margin:4px 0 0;">Cambia, agrega o elimina tus fuentes multimedia.</p>
      </div>
      <div class="prov-list">
        ${st.providers.map((p) => {
          const isActive = p.id === st.activeProviderId;
          const sub = [providerTypeLabel(p.type), p.baseUrl || p.url].filter(Boolean).join(" · ");
          return `<div class="prov-item${isActive ? " active" : ""}">
            <button type="button" class="prov-item-main" data-action="prov-use" data-prov-id="${esc(p.id)}">
              <div class="prov-name">${esc(p.name)} ${isActive ? '<span class="prov-badge">Activo</span>' : ""}</div>
              <div class="prov-sub">${esc(sub)}</div>
            </button>
            ${p.id !== web?.provider?.id ? `<button type="button" class="dl-icon-btn danger" data-action="prov-delete" data-prov-id="${esc(p.id)}" aria-label="Eliminar">${ICONS.trash}</button>` : ""}
          </div>`;
        }).join("") || `<p class="dl-privacy-sub">Aún no hay proveedores configurados.</p>`}
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;margin-top:16px;">
        <button type="button" class="btn btn-primary" style="width:100%;" data-action="prov-add-new">${ICONS.plus} Agregar proveedor</button>
        ${!hasDemo ? `<button type="button" class="btn btn-secondary" style="width:100%;" data-action="prov-add-demo">Agregar catálogo libre (CC)</button>` : ""}
      </div>`;
  }

  // Topbar tint using IntersectionObserver (zero per-frame scroll JS)
  const topSentinel = document.getElementById("top-sentinel");
  if (topbar && topSentinel && "IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (entry) topbar.classList.toggle("scrolled", !entry.isIntersecting);
    }, { threshold: 0 }).observe(topSentinel);
  } else if (topbar) {
    window.addEventListener("scroll", () => {
      topbar.classList.toggle("scrolled", window.scrollY > 24);
    }, { passive: true });
  }

  // Pull-to-refresh on phone/tablet touch
  let ptrStartY = 0;
  let ptrPulling = false;
  document.addEventListener("touchstart", (e) => {
    if (!state.isOnline) return;
    if (!state.detailOpen && window.scrollY <= 2) {
      ptrStartY = e.touches[0].clientY;
      ptrPulling = true;
    }
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!ptrPulling) return;
    const dy = e.touches[0].clientY - ptrStartY;
    if (dy > 60) {
      ptrIndicator.classList.add("visible");
      ptrText.textContent = dy > 110 ? "Suelta para actualizar" : "Desliza para actualizar";
    }
  }, { passive: true });
  document.addEventListener("touchend", (e) => {
    if (!ptrPulling) return;
    const dy = e.changedTouches[0].clientY - ptrStartY;
    ptrPulling = false;
    if (dy > 110 && !state.detailOpen) {
      ptrText.textContent = "Actualizando…";
      API.clearCache?.();
      Promise.resolve(switchTab(state.tab, { force: true })).finally(() => {
        setTimeout(() => ptrIndicator.classList.remove("visible"), 400);
      });
    } else {
      ptrIndicator.classList.remove("visible");
    }
  }, { passive: true });

  // Auto-refresh
  function scheduleAutoRefresh() {
    clearInterval(autoRefreshTimer);
    autoRefreshTimer = setInterval(() => {
      if (document.hidden || state.detailOpen) return;
      const now = Date.now();
      if (state.tab === "inicio" && !state.homeSectionView && now - state.lastRefreshAt > REFRESH_MS.catalog) renderHome(true);
      if (state.tab === "envivo" && now - state.lastLiveRefreshAt > REFRESH_MS.live) renderLive(true);
    }, 60 * 1000);
  }

  window.addEventListener("online", () => {
    applyOfflineUiState(true, { notify: true });
  });
  window.addEventListener("offline", () => {
    applyOfflineUiState(false, { notify: true });
  });

  // ====== NATIVE BRIDGE API ======
  window.RTVC_MOBILE = {
    handleBack() {
      if (pendingAddonState.open) {
        closeAddonConfirmModal();
        return true;
      }
      if (state.partyJoinOpen) {
        closePartyJoinModal();
        return true;
      }
      if (state.providersOpen) {
        closeProvidersModal();
        return true;
      }
      if (obState.open) {
        if (obState.step > 1 && obState.allowBack) {
          obState.step--;
          obState.error = "";
          renderOnboarding();
          return true;
        }
        if (!obState.allowBack && API.getActiveProvider()) {
          closeOnboarding();
          return true;
        }
        return false;
      }
      if (state.dlLimitOpen) {
        closeDownloadLimitModal();
        return true;
      }
      if (state.detailOpen) {
        if (state.detailSubview !== "detail") {
          state.detailSubview = "detail";
          titleInfoContent.hidden = true;
          personContent.hidden = true;
          detailContent.hidden = false;
          return true;
        }
        closeDetail();
        return true;
      }
      if (state.tab === "descargas" && state.downloadsSeriesKey) {
        state.downloadsSeriesKey = null;
        window.scrollTo({ top: 0, behavior: "auto" });
        renderDownloads();
        return true;
      }
      if (state.tab === "inicio" && state.homeSectionView) {
        closeHomeSection();
        return true;
      }
      if (state.tab !== "inicio") {
        switchTab("inicio");
        return true;
      }
      return false;
    },
    openTab(tabName) {
      if (!tabName) return;
      if (state.detailOpen) closeDetail();
      switchTab(String(tabName));
    },
    async openTitle(id) {
      if (!/^[1-9][0-9]{0,8}$/.test(String(id))) return;
      const card = await API.getProductionDetail(id).catch(() => null);
      if (!card || (state.kidsMode && !card.isKids)) {
        showToast("Este título no está disponible.");
        return;
      }
      openDetail(card);
    },
    setSearchQuery(q) {
      state.searchQuery = cleanVoiceQuery(q);
      if (state.detailOpen) closeDetail();
      if (state.tab !== "buscar") switchTab("buscar");
      else renderSearchView();
      scheduleSearch(true);
    },
    onVoiceStatus(msg) {
      showToast(msg);
    },
    onPlaybackResult,
    onAddonDeepLink: handleAddonDeepLink,
    onPartyDeepLink(code) {
      const clean = window.RTVC_WATCH_PARTY?.normalizeCode?.(code) || "";
      if (clean) openPartyJoinModal(clean);
    },
    onDownloadsChanged: applyDownloadsSnapshot,
    onConnectivityChanged(online) {
      applyOfflineUiState(Boolean(online), { notify: true });
    },
    pausePreview() {
      previewEngine.pause();
    },
    resumePreview() {
      previewEngine.resume();
    },
    releaseBackgroundPreview() {
      previewEngine.stop();
    },
    onAppResume() {
      if (Date.now() - state.lastRefreshAt > REFRESH_MS.resume && state.tab === "inicio" && !state.detailOpen) {
        renderHome(true);
      } else {
        previewEngine.resume();
      }
    },
    onResize() {
      // CSS handles responsive grid/rail smoothly; stop stale preview only if needed
    },
    focusSearchInput() {
      if (state.tab !== "buscar") switchTab("buscar");
      setTimeout(() => document.getElementById("search-input")?.focus(), 100);
    }
  };

  // Boot
  updateNavBadges();
  applyOfflineUiState(state.isOnline, { notify: false });
  syncDownloadsFromNative();
  if (!web && !API.getActiveProvider() && state.isOnline) {
    openOnboarding(1);
    notifyNativeReady();
  } else if (!web || !appContent.querySelector(".web-title-summary")) {
    renderHome();
  }
  scheduleAutoRefresh();
})();
