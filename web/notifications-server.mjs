import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { generateVAPIDKeys, sendNotification } from 'web-push';

const minutes = 60_000;
const day = 24 * 60 * minutes;
const exactPushHosts = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com']);
const count = (value) => {
  const valid = value !== null && value !== undefined && value !== '' && Number.isSafeInteger(Number(value));
  return valid && Number(value) >= 0 ? Number(value) : -1;
};
const text = (value) => String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

function readCatalog(snapshot) {
  const widgets = Array.isArray(snapshot?.raw?.widgets) ? snapshot.raw.widgets : [];
  const productions = new Map();
  let hasRecent = false;
  for (const widget of widgets) {
    if (!['horizontalList', 'slider', 'podcastWidget'].includes(widget?.type)) continue;
    const label = text(widget.title).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const recent = label === 'lo mas reciente' || label === 'estrenos';
    const items = widget.contents || widget.items;
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const id = String(item?.id || item?.related_content?.id || '');
      const title = text(item?.title).slice(0, 110);
      if (!/^[1-9]\d{0,8}$/.test(id) || !title) continue;
      const previous = productions.get(id);
      const episodes = item.is_unitary === true ? 0 : count(item.chapters_videos);
      const audios = count(item.chapters_audios);
      productions.set(id, {
        id, title, recent: recent || Boolean(previous?.recent),
        episodes: Math.max(episodes, previous?.episodes ?? -1),
        audios: Math.max(audios, previous?.audios ?? -1)
      });
      hasRecent ||= recent;
    }
  }
  return hasRecent ? productions : null;
}

function parseSubscription(value) {
  const endpoint = value?.endpoint;
  const { p256dh, auth } = value?.keys || {};
  if (typeof endpoint !== 'string' || endpoint.length > 1600 ||
      typeof p256dh !== 'string' || !/^[\w-]{87}$/.test(p256dh) ||
      typeof auth !== 'string' || !/^[\w-]{22}$/.test(auth)) return null;
  const url = URL.canParse(endpoint) ? new URL(endpoint) : null;
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password || url.hash ||
      !url.pathname.slice(1) ||
      !(exactPushHosts.has(url.hostname) || url.hostname.endsWith('.push.apple.com') ||
        url.hostname.endsWith('.notify.windows.com'))) return null;
  return { endpoint: url.href, keys: { p256dh, auth } };
}

export function createNotifications({ directory, origin, catalog, sendPush = sendNotification }) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(directory, 'notifications.sqlite'));
  db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS subscriptions (
      endpoint TEXT PRIMARY KEY, auth TEXT NOT NULL, public_key TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS seen (
      id TEXT PRIMARY KEY, episodes INTEGER NOT NULL, audios INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS news (
      id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER NOT NULL, payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS deliveries (
      news INTEGER REFERENCES news(id) ON DELETE CASCADE,
      endpoint TEXT REFERENCES subscriptions(endpoint) ON DELETE CASCADE,
      next_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (news, endpoint)
    );
    CREATE INDEX IF NOT EXISTS due_deliveries ON deliveries(next_at);
  `);
  const readState = db.prepare('SELECT value FROM state WHERE key = ?');
  const setState = db.prepare('INSERT OR IGNORE INTO state VALUES (?, ?)');
  if (!readState.get('vapid')) setState.run('vapid', JSON.stringify(generateVAPIDKeys()));
  const vapid = { subject: origin + '/', ...JSON.parse(readState.get('vapid').value) };
  const seen = db.prepare('SELECT episodes, audios FROM seen WHERE id = ?');
  const remember = db.prepare(`INSERT INTO seen VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET episodes = MAX(episodes, excluded.episodes), audios = MAX(audios, excluded.audios)`);
  const insertNews = db.prepare('INSERT INTO news (created, payload) VALUES (?, ?)');
  const enqueue = db.prepare('INSERT INTO deliveries (news, endpoint, next_at) SELECT ?, endpoint, ? FROM subscriptions');
  const add = db.prepare(`INSERT INTO subscriptions VALUES (?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET public_key = excluded.public_key WHERE auth = excluded.auth`);
  const remove = db.prepare('DELETE FROM subscriptions WHERE endpoint = ? AND auth = ?');
  const finish = db.prepare('DELETE FROM deliveries WHERE news = ? AND endpoint = ?');
  const retry = db.prepare('UPDATE deliveries SET next_at = ? WHERE news = ? AND endpoint = ?');
  const prune = db.prepare('DELETE FROM news WHERE created < ? OR NOT EXISTS (SELECT 1 FROM deliveries WHERE deliveries.news = news.id)');
  const claim = db.prepare(`UPDATE deliveries SET next_at = ?, attempts = attempts + 1
    WHERE (news, endpoint) IN (
      SELECT news, endpoint FROM deliveries WHERE next_at <= ? ORDER BY next_at, news LIMIT 60
    ) RETURNING news, endpoint, attempts,
      (SELECT payload FROM news WHERE id = deliveries.news) AS payload,
      (SELECT auth FROM subscriptions WHERE subscriptions.endpoint = deliveries.endpoint) AS auth,
      (SELECT public_key FROM subscriptions WHERE subscriptions.endpoint = deliveries.endpoint) AS public_key`);

  function record(snapshot, now) {
    const current = readCatalog(snapshot);
    if (!current) return;
    db.exec('BEGIN IMMEDIATE');
    try {
      const baseline = !readState.get('initialized');
      const changes = [];
      for (const entry of current.values()) {
        const previous = seen.get(entry.id);
        if (!baseline) {
          if (!previous && entry.recent) changes.push({ ...entry, label: entry.title, addition: true });
          else if (previous && ((previous.episodes >= 0 && entry.episodes > previous.episodes) ||
              (previous.audios >= 0 && entry.audios > previous.audios))) {
            changes.push({ ...entry, label: 'Nuevos episodios de ' + entry.title });
          }
        }
        remember.run(entry.id, entry.episodes, entry.audios);
      }
      if (changes.length) {
        const [first, second] = changes;
        const body = second ? [first.title, second.title].join(' · ') +
          (changes.length > 2 ? ' y ' + (changes.length - 2) + ' más' : '') : first.label;
        const payload = {
          title: second ? 'Novedades en Open RTV Colombia' : first.addition ? 'Nuevo en Open RTV Colombia' : 'Nuevos episodios en Open RTV Colombia',
          body, path: second ? '/' : '/titulo/' + first.id
        };
        enqueue.run(insertNews.run(now, JSON.stringify(payload)).lastInsertRowid, now);
      }
      if (baseline) setState.run('initialized', '1');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  async function deliver() {
    const now = Date.now();
    prune.run(now - day);
    const batch = claim.all(now + 5 * minutes, now);
    async function worker() {
      for (let entry = batch.pop(); entry; entry = batch.pop()) {
        try {
          const subscription = { endpoint: entry.endpoint, keys: { p256dh: entry.public_key, auth: entry.auth } };
          const payload = JSON.stringify({ ...JSON.parse(entry.payload), tag: 'openrtv-' + entry.news });
          await sendPush(subscription, payload, {
            vapidDetails: vapid, TTL: 86_400, urgency: 'low', topic: 'openrtv-' + entry.news, timeout: 8000
          });
          finish.run(entry.news, entry.endpoint);
        } catch (error) {
          if (error?.statusCode === 404 || error?.statusCode === 410) remove.run(entry.endpoint, entry.auth);
          else if (entry.attempts >= 6) finish.run(entry.news, entry.endpoint);
          else retry.run(Date.now() + 2 ** entry.attempts * minutes, entry.news, entry.endpoint);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(batch.length, 6) }, worker));
  }

  let running = false;
  let lastSnapshot;
  let lastCheck = 0;
  async function tick() {
    if (running) return;
    running = true;
    const now = Date.now();
    try {
      if (now - lastCheck >= 15 * minutes) {
        lastCheck = now;
        const snapshot = await catalog.refresh();
        if (snapshot && snapshot !== lastSnapshot) {
          record(snapshot, now);
          lastSnapshot = snapshot;
        }
      }
      await deliver();
    } catch {
      console.warn('No se pudo revisar o enviar una tanda de notificaciones.');
    } finally {
      running = false;
    }
  }

  return {
    publicKey: vapid.publicKey,
    start() {
      setInterval(tick, minutes).unref();
      return tick();
    },
    async handle(req, res) {
      const reply = (status) => {
        res.writeHead(status, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        res.end();
      };
      if (req.headers.origin !== origin || req.headers['sec-fetch-site'] === 'cross-site') return reply(403);
      if (!['PUT', 'DELETE'].includes(req.method)) return reply(405);
      if (req.headers['content-type']?.split(';')[0] !== 'application/json') return reply(415);
      if (Number(req.headers['content-length']) > 4096) return reply(413);
      let subscription;
      try {
        let size = 0;
        const chunks = [];
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          size += chunk.length;
          if (size > 4096) return reply(413);
          chunks.push(chunk);
        }
        subscription = parseSubscription(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        return reply(400);
      }
      if (!subscription) return reply(400);
      const { endpoint, keys } = subscription;
      try {
        if (req.method === 'DELETE') {
          remove.run(endpoint, keys.auth);
          return reply(204);
        }
        return reply(add.run(endpoint, keys.auth, keys.p256dh).changes ? 204 : 409);
      } catch {
        return reply(503);
      }
    }
  };
}
