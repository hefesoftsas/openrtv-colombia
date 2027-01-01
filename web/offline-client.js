import {
  begin, heartbeat, complete, snapshot, sweep, downloadEntry, stopDownload, clearDownloads, setLimit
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
  const pending = new Map();
  const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("openrtv-downloads") : null;
  let queue = Promise.resolve();
  let timer;
  let storageInfo = {};
  let lastPublished = "";
  let lastBroadcast = 0;
  let hlsReady;

  function publish() {
    if (timer) return;
    timer = setTimeout(async () => {
      timer = undefined;
      try {
        const data = await snapshot();
        const items = new Map(data.items.map(entry => [entry.downloadId, entry]));
        for (const [id, job] of pending) {
          if (!items.has(id) || (!job.started && ["paused", "failed"].includes(items.get(id).state))) {
            items.set(id, { ...job.payload, downloadId: id, state: "queued", bytes: 0 });
          }
        }
        data.items = [...items.values()].map(({ payload, owner, lease, ...entry }) =>
          ({ ...entry, bytesDownloaded: entry.bytes }));
        if (Number.isFinite(storageInfo.quota) && Number.isFinite(storageInfo.usage)) {
          data.freeDeviceBytes = Math.max(0, storageInfo.quota - storageInfo.usage);
          data.storageEstimated = true;
        }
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

  async function refresh() {
    await sweep().catch(() => {});
    await updateSpace();
  }

  async function sourceFor(payload) {
    if (payload.streamUrl) return api.safeMediaUrl(payload.streamUrl);
    let asset = payload.assetId;
    if (!asset && payload.videoNodeId) {
      if (provider() !== payload.providerId) throw new Error("Vuelve a la fuente de este título para descargarlo.");
      asset = await api.getEpisodeAssetId(payload.videoNodeId);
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

  async function transfer(id, job) {
    if (pending.get(id) !== job) return;
    const signal = job.controller.signal;
    const token = crypto.randomUUID();
    let ping;
    try {
      job.started = await begin(id, job.payload, token);
      if (!job.started) return;
      changed();
      signal.throwIfAborted();
      ping = setInterval(() => heartbeat(id, token).then(active => {
        if (!active) job.controller.abort();
      }).catch(() => job.controller.abort()), 20_000);
      const url = await sourceFor(job.payload);
      if (!url) throw new Error("Esta fuente no tiene un archivo disponible para descargar.");
      const file = await saveMedia({ url, id, token, signal, prepareHls, onProgress: changed });
      signal.throwIfAborted();
      const local = new URL((config.basePath || "/") + "_offline/" + encodeURIComponent(id) + "/" + file, location.origin);
      await complete(id, token, local.href);
    } catch (error) {
      const message = error.name === "QuotaExceededError"
        ? "Se alcanzó el límite de descargas o la cuota del navegador. Libera espacio y reintenta."
        : error instanceof TypeError ? "La fuente no permite la descarga directa o no está disponible." : error.message;
      await stopDownload(id, signal.aborted ? "paused" : "failed", token, message).catch(() => {});
    } finally {
      clearInterval(ping);
      if (pending.get(id) === job) pending.delete(id);
      changed();
      await updateSpace();
    }
  }

  function enqueue(payload) {
    if (!payload.itemId || payload.isLive) return false;
    const id = idFor(payload.providerId, payload.itemId, payload.episodeId);
    if (pending.has(id)) return false;
    const job = { payload, controller: new AbortController(), started: false };
    pending.set(id, job);
    queue = queue.then(() => transfer(id, job)).catch(() => {});
    publish();
    return true;
  }

  function keepStorage() {
    navigator.storage?.persist?.().catch(() => {});
  }

  function cancel(id, state) {
    pending.get(id)?.controller.abort();
    pending.delete(id);
    stopDownload(id, state).then(changed).then(updateSpace).catch(() => {});
  }

  document.documentElement.classList.add("web-downloads-enabled");
  window.RTVC_OFFLINE = {
    downloadId: (itemId, episodeId) => idFor(provider(), itemId, episodeId),
    downloadItem(raw) {
      keepStorage();
      return enqueue({ ...JSON.parse(raw), providerId: provider() });
    },
    downloadBatch(raw) {
      keepStorage();
      const providerId = provider();
      return JSON.parse(raw).filter(payload => enqueue({ ...payload, providerId })).length;
    },
    pauseDownload: id => cancel(id, "paused"),
    resumeDownload(id) {
      keepStorage();
      downloadEntry(id).then(entry => {
        if (entry?.payload && ["paused", "failed"].includes(entry.state)) enqueue(entry.payload);
      }).catch(() => {});
      return true;
    },
    removeDownload: id => cancel(id),
    clearAllDownloads() {
      for (const job of pending.values()) job.controller.abort();
      pending.clear();
      clearDownloads().then(changed).then(updateSpace).catch(() => {});
    },
    setDownloadLimitBytes: bytes => setLimit(bytes).then(changed).catch(() => {}),
    refresh
  };
  channel?.addEventListener("message", publish);
  window.addEventListener("focus", refresh);
  window.addEventListener("online", refresh);
  // Reconcile interrupted transfers even when the page stays open.
  setInterval(() => { if (!document.hidden) refresh(); }, 30_000);
}
