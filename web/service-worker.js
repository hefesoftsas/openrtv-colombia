const { version, files } = /* __RTVC_SHELL__ */ { version: "dev", files: [] };
const basePath = new URL(self.registration.scope).pathname;
const prefix = basePath === "/" ? "openrtv-shell-" : "openrtv:" + basePath + ":shell:";
const cacheName = prefix + version;
const assets = new Set(files);
const artworkCache = "openrtv-catalog-art";
const artworkLimit = 40;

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
  const path = event.notification.data?.path;
  const destination = new URL(/^\/titulo\/[1-9]\d{0,8}$/.test(path) ? path : basePath, self.location.origin);
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = clients.find((client) => client.url === destination.href);
    if (open) return open.focus();
    return self.clients.openWindow(destination.href);
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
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
  } else if (url.pathname === basePath + "config.js") {
    event.respondWith(fetch(request).catch(() => new Response(
      'window.RTVC_WEB_CONFIG={supabaseUrl:"",publicKey:"",offline:true};',
      { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" } }
    )));
  } else if (assets.has(url.pathname + url.search)) {
    event.respondWith((async () => (await caches.match(request, { cacheName })) || fetch(request))());
  }
});
