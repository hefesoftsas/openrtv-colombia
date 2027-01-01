import { createHash } from 'node:crypto';

export const CMS = 'https://cms.rtvcplay.co';
export const HOME = '/api/v1/taxonomy_term/secciones/74';
export const titleId = (value) => /^[1-9]\d{0,8}$/.test(String(value)) ? String(value) : '';
const ttl = 15 * 60_000;
const artworkOrigin = 'https://rtvcplay-v2.s3-accelerate.amazonaws.com';

export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const text = (value) => typeof value === 'string' ? value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : '';

function pictureUrl(value) {
  try {
    const url = new URL(value);
    return url.origin === artworkOrigin ? url.href : '';
  } catch {
    return '';
  }
}

async function upstream(path) {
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
    if (!source) return null;
    const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(4000) });
    const type = response.headers.get('content-type')?.split(';')[0];
    const size = Number(response.headers.get('content-length'));
    if (!response.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(type) || size < 1 || size > 1_500_000) return null;
    const raw = Buffer.from(await response.arrayBuffer());
    if (raw.length !== size) return null;
    const hash = createHash('sha256').update(raw).digest('hex').slice(0, 20);
    const url = '/artwork/' + hash;
    art.set(url, { raw, type, etag: '"' + hash + '"' });
    while (art.size > 8) art.delete(art.keys().next().value);
    return [source, url];
  }

  function refresh() {
    if (home && Date.now() - home.updated < ttl) return Promise.resolve(home);
    if (!pending) pending = (async () => {
      const raw = await upstream(HOME);
      if (!Array.isArray(raw?.widgets)) return home;
      const featured = card(raw.widgets[0]?.contents?.[0]);
      const items = new Map();
      for (const widget of raw.widgets) {
        for (const item of widget.contents || []) {
          const entry = card(item);
          if (entry.id && entry.title && !items.has(entry.id)) items.set(entry.id, entry);
        }
      }
      const results = await Promise.allSettled([...new Set([featured.image, featured.mobile])].map(cacheArtwork));
      const artwork = Object.fromEntries(results.flatMap((r) => r.status === 'fulfilled' && r.value ? [r.value] : []));
      home = { raw, featured, artwork, items, updated: Date.now() };
      return home;
    })().catch(() => home).finally(() => { pending = null; });
    return pending;
  }

  async function title(id) {
    const cached = titles.get(id);
    if (cached && Date.now() - cached.updated < ttl) return cached.value;
    const detail = await upstream('/api/v1/node/production/' + id);
    const name = text(detail?.title);
    const value = name ? {
      id, title: name,
      description: text(detail.longDescription || detail.description),
      image: pictureUrl(detail.resource?.image?.cover_desktop?.path || detail.resource?.image?.poster?.path)
    } : null;
    titles.set(id, { updated: Date.now(), value });
    while (titles.size > 128) titles.delete(titles.keys().next().value);
    return value;
  }

  return { refresh, title, art, snapshot: () => home };
}
