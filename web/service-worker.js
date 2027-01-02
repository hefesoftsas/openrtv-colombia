import { serveDownload, getByBgFetchId, complete, pauseBgFetch, failBgFetch } from "./offline-store.js";
import { writeResponse } from "./offline-media.js";

const { version, files } = JSON.parse("__OPENRTV_SW_CONFIG__");
const basePath = new URL(self.registration.scope).pathname;
const prefix = basePath === "/" ? "openrtv-shell-" : "openrtv:" + basePath + ":shell:";
const cacheName = prefix + version;
const assets = new Set(files);
const artworkCache = "openrtv-catalog-art";
const artworkLimit = 40;
const downloadArtworkCache = "openrtv-download-art";

async function notifyDownloadClients(message) {
  try {
    const bc = typeof BroadcastChannel === "function" ? new BroadcastChannel("openrtv-downloads") : null;
    bc?.postMessage(message);
    bc?.close();
  } catch {}
  try {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clients) {
      if (new URL(client.url).origin === self.location.origin) {
        client.postMessage(message);
      }
    }
  } catch {}
}

async function downloadArtwork(pageUrl) {
  const source = new URL(pageUrl.searchParams.get("url"));
  if (source.protocol !== "https:" || source.username || source.password) return Response.error();
  const cache = await caches.open(downloadArtworkCache);
  const saved = await cache.match(source);
  if (saved) return saved;
  const response = await fetch(source, { credentials: "omit", signal: AbortSignal.timeout(8000) });
  const type = response.headers.get("Content-Type")?.split(";")[0];
  const size = Number(response.headers.get("Content-Length"));
  if (!response.ok || !/^image\/(jpeg|png|avif|webp|gif)$/.test(type) || !size || size > 1_048_576) {
    await response.body?.cancel();
    return Response.error();
  }
  const blob = await response.blob();
  if (blob.size > 1_048_576) return Response.error();
  const picture = new Response(blob, { headers: { "Content-Type": type, "X-Content-Type-Options": "nosniff" } });
  try {
    await cache.put(source, picture.clone());
    const entries = await cache.keys();
    await Promise.all(entries.slice(0, Math.max(0, entries.length - 64)).map(entry => cache.delete(entry)));
  } catch {}
  return picture;
}

async function loadArtwork(request) {
  const cache = await caches.open(artworkCache);
  const saved = await cache.match(request);
  if (saved) return { response: saved };

  const response = await fetch(request);
  const length = response.headers.get("content-length");
  if (!response.ok || response.redirected || Number(length) > 900000) return { response };
  const copy = response.clone();
  const write = (async () => {
    const bytes = length === null ? (await copy.clone().arrayBuffer()).byteLength : Number(length);
    if (!bytes || bytes > 900000) return;
    await cache.put(request, copy);
    const entries = await cache.keys();
    await Promise.all(entries.slice(0, Math.max(0, entries.length - artworkLimit)).map((entry) => cache.delete(entry)));
  })().catch(() => {});
  return { response, write };
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(files);
    const home = await cache.match(basePath);
    const html = await home.text();
    const pictures = new Set(Array.from(
      html.matchAll(/<link rel="preload" as="image" href="(\/artwork\/[0-9a-f]{20})"/g),
      ([, path]) => path
    ));
    await Promise.allSettled([...pictures].map(async (path) => {
      const { write } = await loadArtwork(new Request(new URL(path, self.location.origin)));
      await write;
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(prefix) && key !== cacheName).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("push", (event) => {
  let data;
  try { data = event.data?.json(); } catch { return; }
  if (typeof data?.title !== "string" || typeof data.body !== "string") return;
  const path = /^\/titulo\/[1-9]\d{0,8}$/.test(data.path) ? data.path : "/";
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body, tag: data.tag, icon: basePath + "icons/openrtv-192.png", data: { path }
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  if (event.action === "pause-download") {
    const message = { type: "pause-download", downloadId: data.downloadId || "" };
    event.waitUntil((async () => {
      try {
        const bc = typeof BroadcastChannel === "function" ? new BroadcastChannel("openrtv-downloads") : null;
        bc?.postMessage(message);
        bc?.close();
      } catch {}
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of clients) {
        if (new URL(client.url).origin === self.location.origin) {
          client.postMessage(message);
        }
      }
    })());
    return;
  }
  if (data.tab === "descargas") {
    const destination = new URL(basePath + "#descargas", self.location.origin);
    event.waitUntil((async () => {
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = clients.find((client) => new URL(client.url).origin === self.location.origin);
      if (open) {
        open.postMessage({ type: "open-tab", tab: "descargas" });
        return open.focus();
      }
      return self.clients.openWindow(destination.href);
    })());
    return;
  }
  const path = data.path;
  const destination = new URL(/^\/titulo\/[1-9]\d{0,8}$/.test(path) ? path : basePath, self.location.origin);
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = clients.find((client) => client.url === destination.href);
    if (open) return open.focus();
    return self.clients.openWindow(destination.href);
  })());
});

self.addEventListener("backgroundfetchsuccess", (event) => {
  event.waitUntil((async () => {
    const reg = event.registration;
    const entry = await getByBgFetchId(reg.id);
    if (!entry || entry.state !== "downloading" || !entry.bgMeta) return;
    const label = entry.episodeTitle || entry.title || "Título";
    try { await event.updateUI({ title: `Guardando: ${label}` }); } catch {}
    const urlToName = new Map();
    for (const task of entry.bgMeta.tasks || []) {
      if (task?.url && task?.name) urlToName.set(task.url, task.name);
    }
    const records = await reg.matchAll();
    const totalParts = Math.max(1, Number(entry.bgMeta.totalParts) || records.length);
    let done = Number(entry.bgMeta.completedBase) || 0;
    const controller = new AbortController();
    try {
      for (const record of records) {
        const name = urlToName.get(record.request.url);
        if (!name) continue;
        const response = await record.responseReady;
        await writeResponse(response, entry.downloadId, entry.owner, name, controller.signal, () => {}, done, totalParts);
        done++;
      }
      const localUrl = new URL(basePath + "_offline/" + encodeURIComponent(entry.downloadId) + "/" + entry.bgMeta.entryFile, self.location.origin);
      await complete(entry.downloadId, entry.owner, localUrl.href);
      try { await event.updateUI({ title: `Descarga completada: ${label}` }); } catch {}
      await notifyDownloadClients({ type: "bg-finished", downloadId: entry.downloadId, outcome: "completed", label });
    } catch (error) {
      const msg = error?.name === "QuotaExceededError"
        ? "Se alcanzó el límite de descargas o la cuota del navegador. Libera espacio y reintenta."
        : (error?.message || "No se pudo guardar la descarga en segundo plano.");
      await failBgFetch(entry.downloadId, reg.id, msg).catch(() => {});
      try { await event.updateUI({ title: `Error al guardar: ${label}` }); } catch {}
      await notifyDownloadClients({ type: "bg-finished", downloadId: entry.downloadId, outcome: "failed", label, message: msg });
    }
  })());
});

self.addEventListener("backgroundfetchfail", (event) => {
  event.waitUntil((async () => {
    const reg = event.registration;
    const entry = await getByBgFetchId(reg.id);
    if (!entry) return;
    const label = entry.episodeTitle || entry.title || "Título";
    const msg = "No se pudo completar la descarga en segundo plano. Puedes reintentar.";
    await failBgFetch(entry.downloadId, reg.id, msg).catch(() => {});
    try { await event.updateUI({ title: `Descarga interrumpida: ${label}` }); } catch {}
    await notifyDownloadClients({ type: "bg-finished", downloadId: entry.downloadId, outcome: "failed", label, message: msg });
  })());
});

self.addEventListener("backgroundfetchabort", (event) => {
  event.waitUntil((async () => {
    const reg = event.registration;
    const entry = await getByBgFetchId(reg.id);
    if (!entry) return;
    await pauseBgFetch(entry.downloadId, reg.id).catch(() => {});
    await notifyDownloadClients({ type: "bg-finished", downloadId: entry.downloadId, outcome: "aborted" });
  })());
});

self.addEventListener("backgroundfetchclick", (event) => {
  const destination = new URL(basePath + "#descargas", self.location.origin);
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = clients.find((client) => new URL(client.url).origin === self.location.origin);
    if (open) {
      open.postMessage({ type: "open-tab", tab: "descargas" });
      return open.focus();
    }
    return self.clients.openWindow(destination.href);
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === "GET" && request.destination === "image" && url.origin === self.location.origin &&
      url.pathname === basePath + "_offline-art" && url.search.length < 2500) {
    event.respondWith(downloadArtwork(url).catch(() => Response.error()));
    return;
  }
  if (url.origin === self.location.origin && url.pathname.startsWith(basePath + "_offline/") &&
      ["GET", "HEAD"].includes(request.method)) {
    event.respondWith((async () => {
      const match = /^([^/]+)\/([a-z0-9.-]+)$/.exec(url.pathname.slice((basePath + "_offline/").length));
      if (!match) return new Response(null, { status: 404 });
      try { return await serveDownload(request, decodeURIComponent(match[1]), match[2]); }
      catch { return new Response(null, { status: 503 }); }
    })());
    return;
  }
  if (request.method !== "GET") return;
  const featured = url.origin === self.location.origin && /^\/artwork\/[0-9a-f]{20}$/.test(url.pathname);
  if (request.destination === "image" && featured) {
    const artwork = loadArtwork(request);
    event.respondWith(artwork.then(({ response }) => response, () => fetch(request).catch(() => Response.error())));
    event.waitUntil(artwork.then(({ write }) => write, () => {}));
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate" && (url.pathname === basePath ||
      (basePath === "/" && /^\/titulo\/[1-9]\d{0,8}$/.test(url.pathname)))) {
    event.respondWith(fetch(request, { cache: "no-cache" }).catch(async () => (await caches.match(basePath, { cacheName })) || Response.error()));
  } else if (url.pathname === basePath + "hls.light.min.js") {
    event.respondWith((async () => {
      const cache = await caches.open("openrtv-offline-hls");
      return (await cache.match(request)) || fetch(request).catch(async () =>
        (await cache.match(request, { ignoreSearch: true })) || Response.error());
    })());
  } else if (url.pathname === basePath + "config.js") {
    event.respondWith(fetch(request).catch(() => new Response(
      'window.RTVC_WEB_CONFIG={supabaseUrl:"",publicKey:"",offline:true};',
      { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" } }
    )));
  } else if (assets.has(url.pathname + url.search)) {
    event.respondWith((async () => (await caches.match(request, { cacheName })) || fetch(request))());
  }
});
