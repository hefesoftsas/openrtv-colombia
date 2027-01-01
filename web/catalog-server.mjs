import { createHash } from 'node:crypto';

export const CMS = (process.env.OPENRTV_WEB_CMS_URL || '').replace(/\/+$/, '');
export const HOME = '/api/v1/taxonomy_term/secciones/74';
export const titleId = (value) => /^[1-9]\d{0,8}$/.test(String(value)) ? String(value) : '';
const ttl = 15 * 60_000;
const artworkOrigin = (process.env.OPENRTV_WEB_ARTWORK_ORIGIN || '').replace(/\/+$/, '');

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

export function createCatalog() {
  let home;
  let pending;
  const art = new Map();
  const titles = new Map();

  async function cacheArtwork(source) {
    if (!source) return '';
    const key = '/artwork/' + createHash('sha256').update(source).digest('hex').slice(0, 20);
    if (art.has(key)) return key;
    try {
      const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(3500) });
      const type = response.headers.get('content-type') || '';
      const bytes = response.ok && /^image\/(jpeg|png|webp|avif)/i.test(type) ? Buffer.from(await response.arrayBuffer()) : null;
      if (!bytes?.length || bytes.length > 900_000) return '';
      art.set(key, { raw: bytes, type: type.split(';')[0], etag: 'W/"' + key.slice(9) + '"' });
      return key;
    } catch {
      return '';
    }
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
        const collect = (node) => {
          if (!node || typeof node !== 'object') return;
          if (Array.isArray(node)) { node.forEach(collect); return; }
          if (node.title && (node.image?.poster?.path || node.image?.cover_desktop?.path)) {
            const entry = card(node);
            if (entry.id && entry.title && !items.has(entry.id)) items.set(entry.id, entry);
          }
          if (Array.isArray(node.widgets)) node.widgets.forEach(collect);
          if (Array.isArray(node.items)) node.items.forEach(collect);
        };
        collect(raw);
        const featured = [...items.values()].find((entry) => entry.image) || [...items.values()][0] || null;
        const artwork = {};
        if (featured) {
          for (const src of [featured.image, featured.mobile]) {
            const key = await cacheArtwork(src);
            if (key) artwork[src] = key;
          }
        }
        home = { at: Date.now(), raw, items, featured, artwork };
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
    if (cached && Date.now() - cached.at < ttl) return cached.value;
    const data = await upstream('/api/v1/node/' + valid);
    if (!data) return null;
    const value = card(data);
    titles.set(valid, { at: Date.now(), value });
    return value;
  }

  return { refresh, title, snapshot: () => home || null, art };
}
