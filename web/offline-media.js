import { chunkBytes, prepareResources, saveResource, writeChunk } from "./offline-store.js";

const mediaTypes = {
  m3u8: "application/vnd.apple.mpegurl", ts: "video/mp2t", mp4: "video/mp4",
  m4v: "video/mp4", m4a: "audio/mp4", m4s: "video/iso.segment", aac: "audio/aac", mp3: "audio/mpeg",
  webm: "video/webm", ogg: "audio/ogg", opus: "audio/ogg", wav: "audio/wav", vtt: "text/vtt", webvtt: "text/vtt"
};
const extension = (url) => new URL(url).pathname.toLowerCase().match(/\.([a-z\d]+)$/)?.[1];
const hasPlaylistType = (response) => /^(application\/(vnd\.apple\.mpegurl|x-mpegurl)|audio\/(x-)?mpegurl)\b/i.test(response.headers.get("Content-Type") || "");
const uri = (line) => /(?:^|[:,])URI="([^"]+)"/.exec(line)?.[1];
const attr = (line, name) => new RegExp("(?:^|[:,])" + name + '=(?:"([^"]*)"|([^,]+))').exec(line)?.slice(1).find(value => value !== undefined);
const replaceUri = (line, name) => line.replace(/([:,]URI=)"[^"]+"/, '$1"' + name + '"');

function mediaUrl(value, base) {
  const url = new URL(value, base);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Esta fuente no ofrece una dirección segura para descargar.");
  }
  url.hash = "";
  return url.href;
}

async function fetchMedia(url, signal) {
  const connect = new AbortController();
  const timeout = setTimeout(() => connect.abort(new DOMException("La fuente tardó en responder.", "TimeoutError")), 45_000);
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.any([signal, connect.signal]), credentials: "omit" });
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok || !response.body) {
    const error = new Error("La fuente no entregó el archivo de descarga.");
    error.temporary = response.status === 408 || response.status === 429 || response.status >= 500;
    throw error;
  }
  mediaUrl(response.url);
  return response;
}

async function readChunk(reader) {
  let timer;
  try {
    return await Promise.race([
      reader.read(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new DOMException("La descarga se interrumpió.", "TimeoutError")), 45_000);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function playlistText(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const chunk = await readChunk(reader);
      if (chunk.done) return text + decoder.decode();
      bytes += chunk.value.byteLength;
      if (bytes > 2 * 1024 ** 2) throw new Error("El manifiesto de descarga es demasiado grande.");
      text += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function preferredVariant(lines) {
  const variants = [];
  for (let index = 0; index + 1 < lines.length; index++) {
    const tag = lines[index];
    if (!tag.startsWith("#EXT-X-STREAM-INF:") || lines[index + 1].startsWith("#")) continue;
    const bitrate = Number(attr(tag, "BANDWIDTH")) || 0;
    const height = Number(attr(tag, "RESOLUTION")?.split("x")[1]) || 0;
    const codecs = attr(tag, "CODECS") || "";
    variants.push({ tag, path: lines[index + 1], bitrate, compact: height ? height <= 720 : bitrate <= 2_500_000,
      commonCodec: !codecs || /avc[13]|mp4a/i.test(codecs) });
  }
  const compatible = variants.filter(variant => variant.commonCodec);
  const allowed = compatible.length ? compatible : variants;
  return allowed.filter(variant => variant.compact).sort((a, b) => b.bitrate - a.bitrate)[0] ||
    allowed.sort((a, b) => a.bitrate - b.bitrate)[0];
}

async function makePlan(response, signal) {
  const tasks = new Map();
  const files = new Map();
  const playlists = new Map();
  let selectedBitrate = 0;
  let totalDurationSec = 0;
  function nameFor(map, url, ext) {
    if (!map.has(url)) {
      if (files.size + playlists.size >= 25_000) throw new Error("La descarga supera la cantidad de archivos permitida.");
      map.set(url, "media-" + (files.size + playlists.size) + "." + ext);
    }
    return map.get(url);
  }
  function segment(value, base) {
    const url = mediaUrl(value, base);
    const ext = extension(url);
    const name = nameFor(files, url, mediaTypes[ext] && ext !== "m3u8" ? ext : "bin");
    tasks.set(name, { url });
    return name;
  }
  async function nested(value, base, depth) {
    const url = mediaUrl(value, base);
    if (playlists.has(url)) return playlists.get(url);
    const name = nameFor(playlists, url, "m3u8");
    await parse(await fetchMedia(url, signal), name, depth + 1);
    return name;
  }
  async function parse(input, name, depth) {
    if (depth > 3) throw new Error("El manifiesto tiene demasiados niveles.");
    const base = input.url;
    const lines = (await playlistText(input)).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (lines[0] !== "#EXTM3U") throw new Error("El manifiesto de descarga no es válido.");
    if (lines.some(line => /^#EXT-X-(?:SESSION-)?KEY:/i.test(line) && attr(line, "METHOD") !== "NONE")) {
      throw new Error("La fuente usa una protección que no permite esta descarga.");
    }
    if (lines.some(line => line.includes("{$") || /^#EXT-X-(?:DEFINE|PRELOAD-HINT|RENDITION-REPORT):/.test(line))) {
      throw new Error("Este tipo de manifiesto no está disponible sin conexión.");
    }
    let output = [];
    if (lines.some(line => line.startsWith("#EXT-X-STREAM-INF:"))) {
      const variant = preferredVariant(lines);
      if (!variant) throw new Error("No se encontró una calidad compatible.");
      selectedBitrate = Number(attr(variant.tag, "BANDWIDTH")) || 0;
      playlists.set(base, name);
      output = lines.filter(line => /^(#EXTM3U$|#EXT-X-(VERSION:|INDEPENDENT-SEGMENTS$|START:))/.test(line));
      for (const line of lines.filter(line => line.startsWith("#EXT-X-MEDIA:"))) {
        const type = attr(line, "TYPE");
        if (type && attr(variant.tag, type) && attr(variant.tag, type) === attr(line, "GROUP-ID")) {
          output.push(uri(line) ? replaceUri(line, await nested(uri(line), base, depth)) : line);
        }
      }
      output.push(variant.tag, await nested(variant.path, base, depth));
    } else {
      if (!lines.includes("#EXT-X-ENDLIST") || !lines.some(line => !line.startsWith("#"))) {
        throw new Error("Solo puedes guardar contenido bajo demanda, no transmisiones en vivo.");
      }
      let playlistDuration = 0;
      output = lines.map(line => {
        if (line.startsWith("#EXTINF:")) {
          const sec = parseFloat(line.slice(8));
          if (Number.isFinite(sec) && sec > 0) playlistDuration += sec;
          return line;
        }
        if (!line.startsWith("#")) return segment(line, base);
        if (!uri(line)) return line;
        if (/^#EXT-X-(MAP|PART):/.test(line)) return replaceUri(line, segment(uri(line), base));
        throw new Error("El manifiesto usa una referencia no compatible con descargas.");
      });
      if (playlistDuration > totalDurationSec) totalDurationSec = playlistDuration;
    }
    tasks.set(name, { body: output.join("\n") + "\n", type: mediaTypes.m3u8 });
  }
  await parse(response, "inicio.m3u8", 0);
  const estimatedBytes = selectedBitrate > 0 && totalDurationSec > 0
    ? Math.round((selectedBitrate / 8) * totalDurationSec)
    : 0;
  return { tasks, estimatedBytes };
}

export async function writeResponse(response, id, token, name, signal, onProgress, completedParts, totalParts) {
  const type = response.headers.get("Content-Type")?.split(";")[0] || mediaTypes[extension("https://offline.invalid/" + name)] ||
    "application/octet-stream";
  if (/^(text\/html|application\/(json|dash\+xml))(?:$|;)/i.test(type)) {
    await response.body.cancel();
    throw new Error("La fuente devolvió una página en lugar del archivo.");
  }
  const reader = response.body.getReader();
  const length = Number(response.headers.get("Content-Length")) || 0;
  const buffer = new Uint8Array(chunkBytes);
  let offset = 0;
  let bytes = 0;
  let index = 0;
  async function flush() {
    bytes += offset;
    const within = length ? Math.min(1, bytes / length) : 0;
    const percent = Math.min(99, Math.floor((completedParts + within) / totalParts * 100));
    await writeChunk(id, token, name, index++, new Blob([buffer.subarray(0, offset)]), percent);
    offset = 0;
    onProgress();
  }
  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await readChunk(reader);
      if (done) break;
      for (let consumed = 0; consumed < value.length;) {
        const length = Math.min(chunkBytes - offset, value.length - consumed);
        buffer.set(value.subarray(consumed, consumed + length), offset);
        offset += length;
        consumed += length;
        if (offset === chunkBytes) await flush();
      }
    }
    if (offset) await flush();
    if (!bytes) throw new Error("La fuente devolvió un archivo vacío.");
    await saveResource(id, token, name, type, bytes);
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function planMedia({ url, signal, prepareHls }) {
  const response = await fetchMedia(mediaUrl(url), signal);
  if (extension(response.url) !== "m3u8" && !hasPlaylistType(response)) {
    const ext = extension(response.url);
    if (!mediaTypes[ext] && !/^(audio|video)\//i.test(response.headers.get("Content-Type") || "")) {
      await response.body.cancel();
      throw new Error("Este formato no está disponible para descargar.");
    }
    const entryFile = "inicio." + (mediaTypes[ext] ? ext : "bin");
    const estimatedBytes = Number(response.headers.get("Content-Length")) || 0;
    const finalUrl = response.url;
    await response.body.cancel().catch(() => {});
    return {
      kind: "single",
      entryFile,
      fingerprint: finalUrl,
      estimatedBytes,
      tasks: [{ name: entryFile, url: finalUrl }]
    };
  }
  const { tasks, estimatedBytes } = await makePlan(response, signal);
  await prepareHls();
  const rawPlan = new TextEncoder().encode(JSON.stringify([...tasks]));
  const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", rawPlan))).join(".");
  return {
    kind: "hls",
    entryFile: "inicio.m3u8",
    fingerprint,
    estimatedBytes,
    tasks: [...tasks].map(([name, task]) => ({ name, ...task }))
  };
}

export async function saveMedia({ url, id, token, signal, onProgress, prepareHls }) {
  const response = await fetchMedia(mediaUrl(url), signal);
  if (extension(response.url) !== "m3u8" && !hasPlaylistType(response)) {
    const ext = extension(response.url);
    if (!mediaTypes[ext] && !/^(audio|video)\//i.test(response.headers.get("Content-Type") || "")) {
      await response.body.cancel();
      throw new Error("Este formato no está disponible para descargar.");
    }
    const name = "inicio." + (mediaTypes[ext] ? ext : "bin");
    const saved = await prepareResources(id, token, response.url);
    if (saved.has(name)) await response.body.cancel();
    else await writeResponse(response, id, token, name, signal, onProgress, 0, 1);
    return name;
  }
  const { tasks } = await makePlan(response, signal);
  await prepareHls();
  const rawPlan = new TextEncoder().encode(JSON.stringify([...tasks]));
  const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", rawPlan))).join(".");
  const saved = await prepareResources(id, token, fingerprint);
  let done = saved.size;
  for (const [name, task] of tasks) {
    signal.throwIfAborted();
    if (saved.has(name)) continue;
    if (task.url) {
      await writeResponse(await fetchMedia(task.url, signal), id, token, name, signal, onProgress, done, tasks.size);
    } else {
      const blob = new Blob([task.body]);
      const percent = Math.min(99, Math.round(++done / tasks.size * 100));
      for (let offset = 0; offset < blob.size; offset += chunkBytes) {
        await writeChunk(id, token, name, offset / chunkBytes, blob.slice(offset, offset + chunkBytes), percent);
      }
      await saveResource(id, token, name, task.type, blob.size);
      onProgress();
      continue;
    }
    done++;
  }
  return "inicio.m3u8";
}
