import {
  begin, heartbeat, complete, snapshot, sweep, enqueueDownload, stopDownload, retryDownload, requeue, clearDownloads, setLimit
} from "./offline-store.js";
import { saveMedia } from "./offline-media.js";

const config = window.RTVC_WEB_CONFIG;
if (config?.offlineDownloads && isSecureContext && window.indexedDB && navigator.serviceWorker && window.caches) {
  setupDownloads();
}

function setupDownloads() {
  const api = window.RTVC_API;
  const provider = () => api.getActiveProvider()?.id || "default";
  const idFor = (providerId, itemId, episodeId) => JSON.stringify([providerId, String(itemId), String(episodeId || "")]);
  const thumbnail = url => url && navigator.serviceWorker.controller
    ? (config.basePath || "/") + "_offline-art?url=" + encodeURIComponent(url) : "";
  const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("openrtv-downloads") : null;
  let running = false;
  let leaving = false;
  let active;
  let next;
  let timer;
  let storageInfo = {};
  let lastPublished = "";
  let lastBroadcast = 0;
  let lastNotifAt = 0;
  let lastNotifPct = -1;
  let lastNotifId = "";
  let hlsReady;

  const basePath = config.basePath || "/";
  const notifIcon = basePath + "icons/openrtv-192.png";
  const canNotify = () => "Notification" in window && Notification.permission === "granted" && "serviceWorker" in navigator;

  async function syncDownloadNotification(items, eventInfo) {
    if (!canNotify()) return;
    let reg;
    try { reg = await navigator.serviceWorker.ready; } catch { return; }
    if (!reg?.showNotification) return;

    if (eventInfo?.type === "completed") {
      try {
        await reg.showNotification("Descarga completada", {
          body: `${eventInfo.label} ya está disponible sin conexión.`,
          tag: "openrtv-download-done",
          silent: false,
          icon: notifIcon,
          data: { path: basePath, tab: "descargas" }
        });
      } catch {}
    } else if (eventInfo?.type === "failed") {
      try {
        await reg.showNotification("Error en la descarga", {
          body: `${eventInfo.label}${eventInfo.message ? ` · ${eventInfo.message}` : ""}`,
          tag: "openrtv-download-error",
          silent: false,
          icon: notifIcon,
          data: { path: basePath, tab: "descargas" }
        });
      } catch {}
    }

    const activeItems = (items || []).filter(it => it && (it.state === "downloading" || it.state === "queued"));
    if (!activeItems.length) {
      lastNotifId = "";
      lastNotifPct = -1;
      try {
        const list = await reg.getNotifications({ tag: "openrtv-download-progress" });
        list.forEach(n => n.close());
      } catch {}
      return;
    }

    const current = activeItems.find(it => it.state === "downloading") || activeItems[0];
    const pct = Math.max(0, Math.min(100, Number(current.percent) || 0));
    const now = Date.now();
    const changedId = current.downloadId !== lastNotifId;
    const progressed = Math.abs(pct - lastNotifPct) >= 5;
    if (!changedId && !progressed && now - lastNotifAt < 1500) return;

    lastNotifId = current.downloadId;
    lastNotifPct = pct;
    lastNotifAt = now;
    const label = current.episodeTitle || current.title || "Descarga";
    const queueNote = activeItems.length > 1 ? ` · 1 de ${activeItems.length}` : "";
    const statusText = current.state === "queued" ? "En cola" : `${pct}%`;
    try {
      await reg.showNotification(`Descargando: ${label}`, {
        body: `${statusText}${queueNote}`,
        tag: "openrtv-download-progress",
        silent: true,
        renotify: false,
        icon: notifIcon,
        data: { path: basePath, tab: "descargas", downloadId: current.downloadId },
        actions: [{ action: "pause-download", title: "Pausar" }]
      });
    } catch {}
  }

  function publish(eventInfo) {
    if (eventInfo) {
      snapshot().then(data => syncDownloadNotification(data?.items || [], eventInfo)).catch(() => {});
    }
    if (timer) return;
    timer = setTimeout(async () => {
      timer = undefined;
      try {
        const data = await snapshot();
        data.items = data.items.map(({ payload, owner, lease, plan, writing, ...entry }) =>
          ({ ...entry, artworkUrl: entry.artworkUrl || payload?.artworkUrl, bytesDownloaded: entry.bytes }));
        if (Number.isFinite(storageInfo.quota) && Number.isFinite(storageInfo.usage)) {
          data.freeDeviceBytes = Math.max(0, storageInfo.quota - storageInfo.usage);
          data.storageEstimated = true;
        }
        syncDownloadNotification(data.items).catch(() => {});
        const serialized = JSON.stringify(data);
        if (serialized === lastPublished || !window.RTVC_MOBILE) return;
        lastPublished = serialized;
        window.RTVC_MOBILE.onDownloadsChanged(data);
      } catch {
        document.documentElement.classList.remove("web-downloads-enabled");
      }
    }, 250);
  }

  function changed() {
    publish();
    if (channel && Date.now() - lastBroadcast >= 250) {
      lastBroadcast = Date.now();
      channel.postMessage("changed");
    }
  }

  async function updateSpace() {
    try { storageInfo = (await navigator.storage?.estimate?.()) || {}; } catch {}
    publish();
  }

  async function sourceFor(payload) {
    if (payload.streamUrl) return api.safeMediaUrl(payload.streamUrl);
    let asset = payload.assetId;
    if (!asset && payload.videoNodeId) {
      if (provider() !== payload.providerId && !payload.cmsBaseUrl) {
        throw new Error("Vuelve a la fuente de este título para descargarlo.");
      }
      asset = await api.getEpisodeAssetId(payload.videoNodeId, payload.cmsBaseUrl);
    }
    return asset && api.safeMediaUrl(String(payload.baseUrlHls || "").replace("[node:field_asset_id]", encodeURIComponent(asset)));
  }

  function prepareHls() {
    if (!hlsReady) hlsReady = (async () => {
      const cache = await caches.open("openrtv-offline-hls");
      const url = new URL(config.hls || "/hls.light.min.js", location.origin);
      if (await cache.match(url)) return;
      const response = await fetch(url);
      if (!response.ok) throw new Error("No se pudo guardar el reproductor para usarlo sin conexión.");
      await cache.put(url, response);
      for (const request of await cache.keys()) {
        if (request.url !== url.href) await cache.delete(request);
      }
    })().catch(error => {
      hlsReady = undefined;
      throw error;
    });
    return hlsReady;
  }

  async function transfer(id, token, payload) {
    const controller = new AbortController();
    const { signal } = controller;
    active = { id, token, controller };
    changed();
    if (payload.artworkUrl) {
      const url = thumbnail(api.safeMediaUrl(payload.artworkUrl));
      if (url) new Image().src = url;
    }
    const ping = setInterval(() => heartbeat(id, token).then(owns => {
      if (!owns) controller.abort();
    }).catch(() => controller.abort()), 8000);
    try {
      const url = await sourceFor(payload);
      signal.throwIfAborted();
      if (!url) {
        const error = new Error("La fuente no entregó la dirección para descargar este título.");
        error.temporary = Boolean(payload.videoNodeId);
        throw error;
      }
      const file = await saveMedia({ url, id, token, signal, prepareHls, onProgress: changed });
      signal.throwIfAborted();
      const local = new URL((config.basePath || "/") + "_offline/" + encodeURIComponent(id) + "/" + file, location.origin);
      await complete(id, token, local.href);
      publish({ type: "completed", label: payload.episodeTitle || payload.title || "Título" });
    } catch (error) {
      if (!navigator.onLine || error instanceof TypeError || error.name === "TimeoutError" || error.temporary) {
        const message = error.temporary ? error.message : "No se pudo conectar con la fuente. Puedes reintentar la descarga.";
        await retryDownload(id, token, navigator.onLine, message).catch(() => {});
      } else if (!signal.aborted) {
        const message = error.name === "QuotaExceededError"
          ? "Se alcanzó el límite de descargas o la cuota del navegador. Libera espacio y reintenta."
          : error.message;
        await stopDownload(id, "failed", token, message).catch(() => {});
        publish({ type: "failed", label: payload.episodeTitle || payload.title || "Título", message });
      }
    } finally {
      clearInterval(ping);
      active = undefined;
      changed();
      await updateSpace();
    }
  }

  function schedule(delay = 0) {
    clearTimeout(next);
    next = setTimeout(pump, delay);
  }

  async function pump() {
    if (running || leaving || !navigator.onLine) return;
    running = true;
    try {
      while (!leaving && navigator.onLine) {
        const items = await sweep();
        publish();
        const waiting = items.filter(item => item.state === "queued" && item.payload);
        const job = waiting.find(item => !(item.nextAttempt > Date.now()));
        if (!job) {
          const checks = [...waiting.map(item => item.nextAttempt),
            ...items.filter(item => item.state === "downloading").map(item => item.lease)];
          if (checks.length) schedule(Math.max(500, Math.min(...checks) - Date.now()));
          break;
        }
        const token = crypto.randomUUID();
        const payload = await begin(job.downloadId, token);
        if (payload) await transfer(job.downloadId, token, payload);
      }
    } catch {
      schedule(4000);
    } finally {
      running = false;
    }
  }

  function enqueue(raw) {
    const providerId = provider();
    const cmsBaseUrl = api.getActiveCmsBaseUrl();
    const values = Array.isArray(raw) ? raw : [raw];
    const jobs = values.filter(payload => payload?.itemId && !payload.isLive)
      .map(payload => enqueueDownload(idFor(providerId, payload.itemId, payload.episodeId),
        { ...payload, providerId, cmsBaseUrl: payload.cmsBaseUrl || cmsBaseUrl }));
    Promise.all(jobs).then(() => { changed(); schedule(); }).catch(() => {});
    return jobs.length;
  }

  function keepStorage() {
    navigator.storage?.persist?.().catch(() => {});
  }

  function cancel(id, state) {
    stopDownload(id, state).then(() => {
      if (active?.id === id) active.controller.abort();
      changed();
      schedule();
      return updateSpace();
    }).catch(() => {});
  }

  function refresh() {
    updateSpace();
    schedule();
  }

  function returnToQueue() {
    const job = active;
    if (!job) return;
    retryDownload(job.id, job.token, false, "").then(changed).catch(() => {});
    job.controller.abort();
  }

  document.documentElement.classList.add("web-downloads-enabled");
  window.RTVC_OFFLINE = {
    downloadId: (itemId, episodeId) => idFor(provider(), itemId, episodeId),
    thumbnail,
    downloadItem(raw) { keepStorage(); return enqueue(JSON.parse(raw)) > 0; },
    downloadBatch(raw) { keepStorage(); return enqueue(JSON.parse(raw)); },
    pauseDownload: id => cancel(id, "paused"),
    resumeDownload(id) {
      keepStorage();
      requeue(id).then(() => { changed(); schedule(); }).catch(() => {});
      return true;
    },
    removeDownload: id => cancel(id),
    clearAllDownloads() {
      clearDownloads().then(() => {
        active?.controller.abort();
        changed();
        caches.delete("openrtv-download-art").catch(() => {});
        return updateSpace();
      }).catch(() => {});
    },
    setDownloadLimitBytes: bytes => setLimit(bytes).then(changed).catch(() => {}),
    async requestNotificationPermission() {
      if (!("Notification" in window)) return "unsupported";
      try {
        const perm = await Notification.requestPermission();
        if (perm === "granted") {
          const data = await snapshot();
          syncDownloadNotification(data?.items || []).catch(() => {});
        }
        return perm;
      } catch {
        return "default";
      }
    },
    refresh
  };
  function handleActionMessage(msg) {
    if (msg?.type === "pause-download") {
      cancel(msg.downloadId || active?.id, "paused");
    } else if (msg?.type === "open-tab" && msg.tab) {
      window.RTVC_MOBILE?.openTab?.(msg.tab);
    } else {
      publish();
      schedule();
    }
  }
  channel?.addEventListener("message", event => handleActionMessage(event.data));
  navigator.serviceWorker?.addEventListener?.("message", event => handleActionMessage(event.data));
  if (location.hash === "#descargas") {
    const openDownloadsHash = () => {
      if (window.RTVC_MOBILE?.openTab) window.RTVC_MOBILE.openTab("descargas");
      else setTimeout(openDownloadsHash, 150);
    };
    setTimeout(openDownloadsHash, 150);
  }
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  window.addEventListener("online", refresh);
  window.addEventListener("offline", returnToQueue);
  window.addEventListener("pagehide", () => { leaving = true; returnToQueue(); });
  window.addEventListener("pageshow", () => { leaving = false; refresh(); });
}
