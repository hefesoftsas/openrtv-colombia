import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';

export const CMS = (process.env.OPENRTV_WEB_CMS_URL || '').replace(/\/+$/, '');
export const HOME = '/api/v1/taxonomy_term/secciones/74';
export const titleId = (value) => /^[1-9]\d{0,8}$/.test(String(value)) ? String(value) : '';
const ttl = 15 * 60_000;
const artworkOrigin = (process.env.OPENRTV_WEB_ARTWORK_ORIGIN || '').replace(/\/+$/, '');
const artworkLimit = 2_000_000;

export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const text = (value) => typeof value === 'string' ? value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : '';

function pictureUrl(value) {
  if (!artworkOrigin) return '';
  try {
    const url = new URL(value);
    return url.origin === artworkOrigin ? url.href : '';
  } catch {
    return '';
  }
}

async function upstream(path) {
  if (!CMS) return null;
  const response = await fetch(CMS + path, { redirect: 'error', signal: AbortSignal.timeout(4500) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Catálogo no disponible');
  return response.json();
}

function card(item) {
  return {
    id: titleId(item?.id || item?.related_content?.id),
    title: text(item?.title),
    description: text(item?.micro_synopsis || item?.description),
    image: pictureUrl(item?.image?.cover_desktop?.path || item?.image?.poster?.path),
    mobile: pictureUrl(item?.image?.cover_mobile?.path)
  };
}

function toWebP(bytes, width) {
  return new Promise((resolve) => {
    const process = execFile('cwebp', ['-quiet', '-q', '75', '-resize', String(width), '0', '-o', '-', '--', '-'],
      { encoding: 'buffer', timeout: 1800, maxBuffer: artworkLimit },
      (error, output) => resolve(!error && output.length && output.length < bytes.length ? output : null));
    process.stdin.on('error', () => {});
    process.stdin.end(bytes);
  });
}

export function createCatalog() {
  let home;
  let pending;
  const art = new Map();
  const pendingArtwork = new Map();
  const titles = new Map();

  async function loadArtwork({ source, width }) {
    try {
      const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(3500) });
      const type = (response.headers.get('content-type') || '').split(';')[0];
      if (!response.ok || !/^image\/(jpeg|png|webp|avif)$/i.test(type) ||
          Number(response.headers.get('content-length')) > artworkLimit) {
        await response.body?.cancel();
        return null;
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > artworkLimit) return null;
        chunks.push(chunk);
      }
      if (!size) return null;
      const bytes = Buffer.concat(chunks, size);
      const optimized = type === 'image/avif' ? null : await toWebP(bytes, width);
      const raw = optimized || bytes;
      return { raw, type: optimized ? 'image/webp' : type,
        etag: 'W/"' + createHash('sha256').update(raw).digest('hex').slice(0, 20) + '"' };
    } catch {
      return null;
    }
  }

  async function artwork(path) {
    if (art.has(path)) return art.get(path);
    if (pendingArtwork.has(path)) return pendingArtwork.get(path);
    const entry = home?.artSources.get(path);
    if (!entry) return null;
    if (pendingArtwork.size >= 8) return { redirect: entry.source };
    const request = loadArtwork(entry).then((asset) => {
      if (!asset) return { redirect: entry.source };
      if (asset.raw.length <= 400_000) {
        if (art.size >= 96) art.delete(art.keys().next().value);
        art.set(path, asset);
      }
      return asset;
    }).finally(() => pendingArtwork.delete(path));
    pendingArtwork.set(path, request);
    return request;
  }

  async function refresh() {
    if (!CMS) return null;
    if (home && Date.now() - home.at < ttl) return home;
    if (pending) return pending;
    pending = (async () => {
      try {
        const raw = await upstream(HOME);
        if (!raw) return home || null;
        const items = new Map();
        const posters = new Set();
        const covers = new Set();
        const collect = (node) => {
          if (!node || typeof node !== 'object') return;
          if (Array.isArray(node)) { node.forEach(collect); return; }
          if (node.title && (node.image?.poster?.path || node.image?.cover_desktop?.path)) {
            const entry = card(node);
            if (entry.id && entry.title && !items.has(entry.id)) items.set(entry.id, entry);
            const poster = pictureUrl(node.image?.poster?.path);
            if (poster) posters.add(poster);
            const cover = pictureUrl(node.image?.cover_desktop?.path);
            if (cover) covers.add(cover);
          }
          for (const children of [node.widgets, node.contents || node.items]) {
            if (Array.isArray(children)) children.forEach(collect);
          }
        };
        collect(raw);
        const featured = [...items.values()].find((entry) => entry.image) || [...items.values()][0] || null;
        const artworkPaths = {};
        const artSources = new Map();
        const register = (source, width) => {
          if (!source) return;
          const path = '/artwork/' + createHash('sha256').update(width + ':' + source).digest('hex').slice(0, 20);
          artworkPaths[source] = path;
          artSources.set(path, { source, width });
        };
        for (const poster of posters) register(poster, 360);
        for (const cover of covers) {
          if (!posters.has(cover)) register(cover, 640);
        }
        register(featured?.image, 1280);
        if (featured?.mobile !== featured?.image) register(featured?.mobile, 640);
        home = { at: Date.now(), raw, items, featured, artwork: artworkPaths, artSources };
        void Promise.all([artwork(artworkPaths[featured?.image]), artwork(artworkPaths[featured?.mobile])]);
        return home;
      } catch {
        return home || null;
      } finally {
        pending = null;
      }
    })();
    return pending;
  }

  async function title(id) {
    if (!CMS) return null;
    const valid = titleId(id);
    if (!valid) return null;
    const cached = titles.get(valid);
    if (cached && Date.now() < cached.expires) return cached.value;
    let data;
    try {
      data = await upstream('/api/v1/node/production/' + valid);
    } catch (error) {
      const listed = (home || await refresh())?.items.get(valid);
      if (!listed?.description) throw error;
      const value = { ...listed, summaryOnly: true };
      titles.set(valid, { expires: Date.now() + 60_000, value });
      return value;
    }
    if (!data) return null;
    const value = card({ ...data, id: valid, image: data.resource?.image || data.image });
    titles.set(valid, { expires: Date.now() + ttl, value });
    return value;
  }

  return { refresh, title, snapshot: () => home || null, artwork };
}
