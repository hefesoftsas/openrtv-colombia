export const limitBytes = 12 * 1024 ** 3;
export const chunkBytes = 2 * 1024 ** 2;
export const leaseMs = 30_000;
export const bgLeaseMs = 24 * 60 * 60_000;

let opening;
function database() {
  if (!opening) opening = new Promise((resolve, reject) => {
    const request = indexedDB.open("openrtv-downloads", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("downloads", { keyPath: "downloadId" });
      db.createObjectStore("resources", { keyPath: ["id", "name"] });
      db.createObjectStore("chunks", { keyPath: ["id", "name", "index"] });
      db.createObjectStore("settings");
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        opening = undefined;
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch(error => {
    opening = undefined;
    throw error;
  });
  return opening;
}

function read(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction(names, mode, operation) {
  const db = await database();
  const tx = db.transaction(names, mode);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error("No se pudo guardar la descarga."));
  });
  const stores = names.map(name => tx.objectStore(name));
  try {
    const value = await operation(...stores);
    await done;
    return value;
  } catch (error) {
    try { tx.abort(); } catch {}
    await done.catch(() => {});
    throw error;
  }
}

const allStores = ["downloads", "resources", "chunks", "settings"];
const prefixRange = (id) => IDBKeyRange.bound([id], [id, []]);
const owned = (entry, token) => entry?.state === "downloading" && entry.owner === token;
const activeOwner = (entry) => entry?.state === "downloading" && entry.lease > Date.now();
const release = { owner: "", lease: 0, bgFetchId: "", bgMeta: null, displayBytes: 0 };

async function erase(entry, resources, chunks, settings) {
  if (!entry) return;
  const id = entry.downloadId;
  resources.delete(prefixRange(id));
  chunks.delete(prefixRange(id));
  const used = await read(settings.get("used")) || 0;
  settings.put(Math.max(0, used - (entry.bytes || 0)), "used");
}

async function discardUnfinished(entry, chunks, settings) {
  if (!entry.writing) return;
  chunks.delete(IDBKeyRange.bound([entry.downloadId, entry.writing], [entry.downloadId, entry.writing, []]));
  const bytes = entry.writingBytes || 0;
  settings.put(Math.max(0, (await read(settings.get("used")) || 0) - bytes), "used");
  entry.bytes -= bytes;
  entry.writing = "";
  entry.writingBytes = 0;
}

export function enqueueDownload(id, payload) {
  return transaction(["downloads"], "readwrite", async downloads => {
    if (await read(downloads.get(id))) return;
    downloads.add({ ...payload, payload, downloadId: id, streamUrl: "", bytes: 0, state: "queued", percent: 0 });
  });
}

export function begin(id, token) {
  return transaction(["downloads", "chunks", "settings"], "readwrite", async (downloads, chunks, settings) => {
    const entry = await read(downloads.get(id));
    if (entry?.state !== "queued" || entry.nextAttempt > Date.now()) return false;
    await discardUnfinished(entry, chunks, settings);
    downloads.put({ ...entry, state: "downloading", owner: token, lease: Date.now() + leaseMs, error: "" });
    return entry.payload;
  });
}

export function prepareResources(id, token, plan) {
  return transaction(allStores, "readwrite", async (downloads, resources, chunks, settings) => {
    const entry = await read(downloads.get(id));
    if (!owned(entry, token)) throw new DOMException("Descarga detenida.", "AbortError");
    if (entry.plan === plan) {
      return new Set((await read(resources.getAllKeys(prefixRange(id)))).map(([, name]) => name));
    }
    await erase(entry, resources, chunks, settings);
    downloads.put({ ...entry, plan, bytes: 0, percent: 0, writing: "", writingBytes: 0 });
    return new Set();
  });
}

export function attachBgFetch(id, token, bgFetchId, bgMeta) {
  return transaction(["downloads"], "readwrite", async downloads => {
    const entry = await read(downloads.get(id));
    if (!owned(entry, token)) return false;
    downloads.put({ ...entry, bgFetchId, bgMeta, lease: Date.now() + bgLeaseMs });
    return true;
  });
}

export function clearBgFetch(id, token) {
  return transaction(["downloads"], "readwrite", async downloads => {
    const entry = await read(downloads.get(id));
    if (!owned(entry, token)) return false;
    downloads.put({ ...entry, bgFetchId: "", bgMeta: null, displayBytes: 0, lease: Date.now() + leaseMs });
    return true;
  });
}

export function updateBgProgress(id, bgFetchId, { bytes, percent }) {
  return transaction(["downloads"], "readwrite", async downloads => {
    const entry = await read(downloads.get(id));
    if (!entry || entry.state !== "downloading" || entry.bgFetchId !== bgFetchId) return false;
    const nextPct = Math.max(entry.percent || 0, Math.min(99, Math.floor(Number(percent) || 0)));
    const nextBytes = Math.max(entry.bytes || 0, entry.displayBytes || 0, Math.floor(Number(bytes) || 0));
    downloads.put({ ...entry, percent: nextPct, displayBytes: nextBytes, lease: Date.now() + bgLeaseMs });
    return true;
  });
}

export function getByBgFetchId(bgFetchId) {
  if (!bgFetchId) return Promise.resolve(null);
  return transaction(["downloads"], "readonly", async downloads => {
    const all = await read(downloads.getAll());
    return all.find(entry => entry?.bgFetchId === bgFetchId) || null;
  });
}

export function pauseBgFetch(id, bgFetchId) {
  return transaction(["downloads", "chunks", "settings"], "readwrite", async (downloads, chunks, settings) => {
    const entry = await read(downloads.get(id));
    if (!entry || entry.state !== "downloading" || entry.bgFetchId !== bgFetchId) return false;
    await discardUnfinished(entry, chunks, settings);
    downloads.put({ ...entry, state: "paused", error: "", ...release, nextAttempt: 0 });
    return true;
  });
}

export function failBgFetch(id, bgFetchId, error) {
  return transaction(["downloads", "chunks", "settings"], "readwrite", async (downloads, chunks, settings) => {
    const entry = await read(downloads.get(id));
    if (!entry || entry.state !== "downloading" || entry.bgFetchId !== bgFetchId) return false;
    await discardUnfinished(entry, chunks, settings);
    downloads.put({ ...entry, state: "failed", error, ...release });
    return true;
  });
}

export function heartbeat(id, token) {
  return transaction(["downloads"], "readwrite", async downloads => {
    const entry = await read(downloads.get(id));
    if (!owned(entry, token)) return false;
    const ttl = entry.bgFetchId ? bgLeaseMs : leaseMs;
    downloads.put({ ...entry, lease: Date.now() + ttl });
    return true;
  });
}

export function writeChunk(id, token, name, index, blob, percent) {
  return transaction(["downloads", "chunks", "settings"], "readwrite", async (downloads, chunks, settings) => {
    const entry = await read(downloads.get(id));
    if (!owned(entry, token)) throw new DOMException("Descarga detenida.", "AbortError");
    const used = await read(settings.get("used")) || 0;
    const limit = await read(settings.get("limit")) || limitBytes;
    if (used + blob.size > limit) throw new DOMException("Límite de almacenamiento alcanzado.", "QuotaExceededError");
    chunks.add({ id, name, index, blob });
    settings.put(used + blob.size, "used");
    downloads.put({ ...entry, bytes: entry.bytes + blob.size, percent: Math.max(entry.percent, percent),
      writing: name, writingBytes: (entry.writingBytes || 0) + blob.size, lease: Date.now() + (entry.bgFetchId ? bgLeaseMs : leaseMs) });
  });
}

export function saveResource(id, token, name, type, bytes) {
  return transaction(["downloads", "resources"], "readwrite", async (downloads, resources) => {
    const entry = await read(downloads.get(id));
    if (!owned(entry, token)) throw new DOMException("Descarga detenida.", "AbortError");
    resources.add({ id, name, type, bytes });
    downloads.put({ ...entry, writing: "", writingBytes: 0 });
  });
}

export function complete(id, token, streamUrl) {
  return transaction(["downloads"], "readwrite", async downloads => {
    const entry = await read(downloads.get(id));
    if (!owned(entry, token)) return;
    downloads.put({ ...entry, streamUrl, artworkUrl: entry.artworkUrl || entry.payload?.artworkUrl,
      assetId: "", baseUrlHls: "", payload: null, state: "completed", ...release, percent: 100 });
  });
}

export function stopDownload(id, state, token, error = "") {
  return transaction(allStores, "readwrite", async (downloads, resources, chunks, settings) => {
    const entry = await read(downloads.get(id));
    if (!entry || (token && !owned(entry, token)) || (state && entry.state === "completed")) return;
    if (!state || state === "failed") {
      await erase(entry, resources, chunks, settings);
      if (!state) downloads.delete(id);
      else downloads.put({ ...entry, state, error, bytes: 0, ...release, percent: 0, plan: "", writing: "", writingBytes: 0 });
      return;
    }
    await discardUnfinished(entry, chunks, settings);
    downloads.put({ ...entry, state, error, ...release, nextAttempt: 0 });
  });
}

export function retryDownload(id, token, countAttempt, error) {
  return transaction(["downloads", "chunks", "settings"], "readwrite", async (downloads, chunks, settings) => {
    const entry = await read(downloads.get(id));
    if (!owned(entry, token)) return;
    await discardUnfinished(entry, chunks, settings);
    const attempts = (entry.attempts || 0) + Number(Boolean(countAttempt));
    downloads.put({ ...entry, ...release, attempts, error,
      state: countAttempt && attempts >= 3 ? "failed" : "queued", nextAttempt: countAttempt ? Date.now() + 2500 * attempts : 0 });
  });
}

export function requeue(id) {
  return transaction(["downloads"], "readwrite", async downloads => {
    const entry = await read(downloads.get(id));
    if (entry?.payload && ["paused", "failed"].includes(entry.state)) {
      downloads.put({ ...entry, state: "queued", error: "", attempts: 0, nextAttempt: 0 });
    }
  });
}

export function sweep() {
  return transaction(["downloads"], "readwrite", async downloads => {
    const items = await read(downloads.getAll());
    for (const entry of items) {
      const oldNetworkError = entry.state === "failed" && entry.payload && entry.attempts === undefined &&
        entry.error === "La fuente no permite la descarga directa o no está disponible.";
      if (oldNetworkError) Object.assign(entry, { state: "queued", error: "", attempts: 0, nextAttempt: 0 });
      else {
        if (entry.state !== "downloading" || activeOwner(entry)) continue;
        Object.assign(entry, { state: "queued", ...release, nextAttempt: 0 });
      }
      downloads.put(entry);
    }
    return items;
  });
}

export function clearDownloads() {
  return transaction(allStores, "readwrite", (downloads, resources, chunks, settings) => {
    downloads.clear();
    resources.clear();
    chunks.clear();
    settings.put(0, "used");
  });
}

export function setLimit(bytes) {
  return transaction(["settings"], "readwrite", settings => {
    settings.put(Math.min(limitBytes, Math.max(limitBytes / 24, Number(bytes) || limitBytes)), "limit");
  });
}

export function snapshot() {
  return transaction(["downloads", "settings"], "readonly", async (downloads, settings) => ({
    items: await read(downloads.getAll()),
    totalBytes: await read(settings.get("used")) || 0,
    limitBytes: await read(settings.get("limit")) || limitBytes
  }));
}

function byteRange(value, size) {
  if (!value) return [0, size - 1];
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return start <= end && start < size ? [start, end] : null;
}

export async function serveDownload(request, id, name) {
  const resource = await transaction(["downloads", "resources"], "readonly", async (downloads, resources) => {
    const entry = await read(downloads.get(id));
    if (entry?.state === "completed") return read(resources.get([id, name]));
  });
  if (!resource) return new Response(null, { status: 404 });
  const range = request.headers.get("Range");
  const bounds = byteRange(range, resource.bytes);
  if (!bounds) return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + resource.bytes } });
  let [position, end] = bounds;
  const headers = {
    "Content-Type": resource.type,
    "Content-Length": String(end - position + 1),
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store"
  };
  if (range) headers["Content-Range"] = `bytes ${position}-${end}/${resource.bytes}`;
  const body = request.method === "HEAD" ? null : new ReadableStream({
    async pull(controller) {
      const index = Math.floor(position / chunkBytes);
      const record = await transaction(["chunks"], "readonly", chunks => read(chunks.get([id, name, index])));
      if (!record?.blob.size) return controller.error(new Error("Descarga incompleta."));
      const offset = index * chunkBytes;
      const data = await record.blob.slice(position - offset, end + 1 - offset).arrayBuffer();
      controller.enqueue(new Uint8Array(data));
      position += data.byteLength;
      if (position > end) controller.close();
    }
  });
  return new Response(body, { headers, status: range ? 206 : 200 });
}
