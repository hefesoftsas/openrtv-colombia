import { randomBytes } from 'node:crypto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const MAX_ROOMS = 100;
const MAX_PEERS_PER_ROOM = 8;
const DISCONNECT_GRACE_MS = 12_000;
const STALE_PEER_MS = 45_000;
const EMPTY_ROOM_TTL_MS = 15 * 60_000;
const MAX_ROOM_IDLE_MS = 4 * 60 * 60_000;
const CLEANUP_INTERVAL_MS = 30_000;
const KEEPALIVE_INTERVAL_MS = 20_000;
const VALID_CLIENTS = new Set(['web', 'desktop', 'mobile', 'tv']);
const VALID_SIGNALS = new Set(['offer', 'answer', 'ice']);
const VALID_ACTIONS = new Set(['play', 'pause', 'seek', 'media', 'heartbeat', 'state']);
const VALID_REACTIONS = new Set(['❤️', '😂', '🔥', '👏', '😮', '😢']);
const MAX_MESSAGES = 80;

function formatShortTime(ms) {
  const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
};

function randomCode() {
  const bytes = randomBytes(CODE_LENGTH);
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

function normalizeCode(raw) {
  const clean = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{4,10}$/.test(clean) ? clean : '';
}

function sanitizeName(raw, client) {
  const fallback = client === 'tv' ? 'TV' : client === 'mobile' ? 'Móvil' : client === 'desktop' ? 'Escritorio' : 'Invitado';
  const text = String(raw || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  return (text || fallback).slice(0, 28);
}

function sanitizeClient(raw) {
  const value = String(raw || 'web').toLowerCase();
  return VALID_CLIENTS.has(value) ? value : 'web';
}

function sanitizeUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.length > 2000) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.href;
  } catch {
    return '';
  }
}

function sanitizeString(raw, maxLen = 200) {
  return String(raw || '').replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

function sanitizeMedia(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const itemId = sanitizeString(raw.itemId, 120);
  const title = sanitizeString(raw.title, 180);
  const streamUrl = sanitizeUrl(raw.streamUrl);
  const assetId = sanitizeString(raw.assetId, 120);
  const baseUrlHls = sanitizeString(raw.baseUrlHls, 500);
  if (!itemId && !streamUrl && !assetId && !title) return null;
  return {
    itemId,
    title: title || 'Open RTV Colombia',
    subtitle: sanitizeString(raw.subtitle, 180),
    streamUrl,
    assetId,
    videoNodeId: sanitizeString(raw.videoNodeId, 120),
    baseUrlHls: baseUrlHls.includes('[node:field_asset_id]') ? baseUrlHls : '',
    cmsBaseUrl: sanitizeUrl(raw.cmsBaseUrl),
    mediaType: ['video', 'audio', 'live'].includes(String(raw.mediaType || '').toLowerCase())
      ? String(raw.mediaType).toLowerCase()
      : (raw.isLive ? 'live' : 'video'),
    isLive: Boolean(raw.isLive),
    artworkUrl: sanitizeUrl(raw.artworkUrl),
    episodeId: sanitizeString(raw.episodeId, 120),
    episodeTitle: sanitizeString(raw.episodeTitle, 180),
    seasonTitle: sanitizeString(raw.seasonTitle, 120),
    playlistIndex: Number.isFinite(Number(raw.playlistIndex)) ? Math.max(0, Math.floor(Number(raw.playlistIndex))) : 0,
    duration: sanitizeString(raw.duration, 40)
  };
}

function sendJson(res, status, data) {
  const body = Buffer.from(JSON.stringify(data));
  res.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': body.length
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 16_384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        const err = new Error('PAYLOAD_TOO_LARGE');
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        const err = new Error('INVALID_JSON');
        err.status = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function writeSse(res, event, payload) {
  if (!res || res.destroyed || res.writableEnded) return false;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

export function createWatchPartyService({ getPublicOrigin } = {}) {
  const rooms = new Map();

  const roomUrls = (code) => {
    const rawOrigin = typeof getPublicOrigin === 'function' ? getPublicOrigin() : '';
    const origin = (rawOrigin || 'https://openrtv.cloud.hefesoft.com').replace(/\/+$/, '');
    return {
      roomUrl: `${origin}/sala/${code}`,
      deepLink: `openrtv://party?code=${code}`
    };
  };

  const publicPeer = (room, peer) => ({
    peerId: peer.peerId,
    name: peer.name,
    client: peer.client,
    isHost: room.hostPeerId === peer.peerId,
    muted: peer.muted,
    speaking: peer.speaking,
    micAvailable: peer.micAvailable,
    joinedAt: peer.joinedAt,
    connected: Boolean(peer.res && !peer.res.destroyed && !peer.res.writableEnded)
  });

  const peerList = (room) => [...room.peers.values()].map((p) => publicPeer(room, p));

  const broadcast = (room, event, payload, excludePeerId = null) => {
    for (const peer of room.peers.values()) {
      if (excludePeerId && peer.peerId === excludePeerId) continue;
      if (peer.res) writeSse(peer.res, event, payload);
    }
  };

  const appendMessage = (room, msg) => {
    if (!Array.isArray(room.messages)) room.messages = [];
    const entry = {
      id: randomBytes(5).toString('hex'),
      timestampMs: Date.now(),
      ...msg
    };
    room.messages.push(entry);
    if (room.messages.length > MAX_MESSAGES) {
      room.messages.splice(0, room.messages.length - MAX_MESSAGES);
    }
    return entry;
  };

  const emitSystemMessage = (room, text) => {
    if (!text) return;
    const entry = appendMessage(room, {
      peerId: 'system',
      name: '',
      client: 'web',
      text: sanitizeString(text, 200),
      system: true
    });
    broadcast(room, 'chat', entry);
  };

  const removePeer = (room, peerId, reason = 'left') => {
    const peer = room.peers.get(peerId);
    if (!peer) return false;
    if (peer.disconnectTimer) {
      clearTimeout(peer.disconnectTimer);
      peer.disconnectTimer = null;
    }
    if (peer.res && !peer.res.destroyed && !peer.res.writableEnded) {
      try { peer.res.end(); } catch {}
    }
    peer.res = null;
    room.peers.delete(peerId);
    room.updatedAt = Date.now();

    let newHostPeerId = room.hostPeerId;
    if (room.hostPeerId === peerId) {
      const nextPeer = [...room.peers.values()].find((p) => p.res && !p.res.destroyed) || [...room.peers.values()][0] || null;
      newHostPeerId = nextPeer ? nextPeer.peerId : '';
      room.hostPeerId = newHostPeerId;
    }

    if (room.peers.size === 0) {
      room.emptySince = Date.now();
    } else {
      broadcast(room, 'peer-left', {
        peerId,
        name: peer.name,
        reason,
        hostPeerId: room.hostPeerId,
        peers: peerList(room)
      });
      emitSystemMessage(room, `${peer.name} salió de la sala`);
    }
    return true;
  };

  const generateUniqueCode = () => {
    for (let i = 0; i < 40; i++) {
      const code = randomCode();
      if (!rooms.has(code)) return code;
    }
    return randomBytes(4).toString('hex').toUpperCase();
  };

  const authenticate = (room, peerId, token) => {
    if (!room || !peerId || !token) return null;
    const peer = room.peers.get(String(peerId));
    if (!peer || peer.token !== String(token)) return null;
    return peer;
  };

  const createPeer = (room, nameRaw, clientRaw) => {
    const client = sanitizeClient(clientRaw);
    const peer = {
      peerId: randomBytes(6).toString('hex'),
      token: randomBytes(12).toString('hex'),
      name: sanitizeName(nameRaw, client),
      client,
      muted: true,
      speaking: false,
      micAvailable: false,
      joinedAt: Date.now(),
      disconnectedAt: null,
      disconnectTimer: null,
      announced: false,
      res: null
    };
    room.peers.set(peer.peerId, peer);
    room.emptySince = 0;
    room.updatedAt = Date.now();
    if (!room.hostPeerId) room.hostPeerId = peer.peerId;
    return peer;
  };

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      for (const peer of [...room.peers.values()]) {
        if (!peer.res && peer.disconnectedAt && now - peer.disconnectedAt > STALE_PEER_MS) {
          removePeer(room, peer.peerId, 'timeout');
        }
      }
      if (room.peers.size === 0) {
        if (room.emptySince && now - room.emptySince > EMPTY_ROOM_TTL_MS) {
          rooms.delete(code);
        }
      } else if (now - room.updatedAt > MAX_ROOM_IDLE_MS) {
        for (const peer of [...room.peers.values()]) {
          removePeer(room, peer.peerId, 'expired');
        }
        rooms.delete(code);
      }
    }
  }, CLEANUP_INTERVAL_MS);
  cleanupTimer.unref?.();

  const keepaliveTimer = setInterval(() => {
    for (const room of rooms.values()) {
      for (const peer of room.peers.values()) {
        if (peer.res && !peer.res.destroyed && !peer.res.writableEnded) {
          try { peer.res.write(': keepalive\n\n'); } catch {}
        }
      }
    }
  }, KEEPALIVE_INTERVAL_MS);
  keepaliveTimer.unref?.();

  const handleRequest = async (req, res, url) => {
    const path = url.pathname;
    if (!path.startsWith('/api/watch-party/')) return false;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return true;
    }

    try {
      // POST /api/watch-party/rooms
      if (path === '/api/watch-party/rooms' && req.method === 'POST') {
        if (rooms.size >= MAX_ROOMS) {
          sendJson(res, 503, { error: 'Límite temporal de salas alcanzado. Intenta en unos minutos.' });
          return true;
        }
        const body = await readJsonBody(req, 16_384);
        const code = generateUniqueCode();
        const now = Date.now();
        const room = {
          code,
          createdAt: now,
          updatedAt: now,
          emptySince: 0,
          hostPeerId: '',
          peers: new Map(),
          messages: [],
          state: {
            playing: Boolean(body.playing),
            positionMs: Number.isFinite(Number(body.positionMs)) ? Math.max(0, Math.floor(Number(body.positionMs))) : 0,
            playbackRate: 1,
            media: sanitizeMedia(body.media),
            action: 'state',
            actorPeerId: '',
            actorName: '',
            serverTimeMs: now
          }
        };
        const peer = createPeer(room, body.name, body.client);
        room.state.actorPeerId = peer.peerId;
        room.state.actorName = peer.name;
        rooms.set(code, room);
        const urls = roomUrls(code);
        sendJson(res, 201, {
          code,
          peerId: peer.peerId,
          token: peer.token,
          isHost: true,
          serverNowMs: now,
          ...urls,
          state: room.state,
          peers: peerList(room),
          messages: room.messages
        });
        return true;
      }

      const roomMatch = path.match(/^\/api\/watch-party\/rooms\/([^/]+)(?:\/([a-z-]+))?$/i);
      if (!roomMatch) {
        sendJson(res, 404, { error: 'Ruta no encontrada.' });
        return true;
      }

      const code = normalizeCode(decodeURIComponent(roomMatch[1]));
      const action = (roomMatch[2] || '').toLowerCase();
      const room = code ? rooms.get(code) : null;

      if (!room) {
        sendJson(res, 404, { error: 'Sala no encontrada o expirada.' });
        return true;
      }

      // GET /api/watch-party/rooms/:code
      if (!action && req.method === 'GET') {
        const host = room.peers.get(room.hostPeerId);
        const urls = roomUrls(code);
        sendJson(res, 200, {
          code,
          peerCount: room.peers.size,
          maxPeers: MAX_PEERS_PER_ROOM,
          hostName: host?.name || '',
          serverNowMs: Date.now(),
          ...urls,
          state: room.state
        });
        return true;
      }

      // POST /api/watch-party/rooms/:code/join
      if (action === 'join' && req.method === 'POST') {
        if (room.peers.size >= MAX_PEERS_PER_ROOM) {
          sendJson(res, 409, { error: 'La sala está llena (máximo ' + MAX_PEERS_PER_ROOM + ' personas).' });
          return true;
        }
        const body = await readJsonBody(req, 16_384);
        const peer = createPeer(room, body.name, body.client);
        const urls = roomUrls(code);
        sendJson(res, 200, {
          code,
          peerId: peer.peerId,
          token: peer.token,
          isHost: room.hostPeerId === peer.peerId,
          serverNowMs: Date.now(),
          ...urls,
          state: room.state,
          peers: peerList(room),
          messages: room.messages
        });
        return true;
      }

      // GET /api/watch-party/rooms/:code/events?peerId=...&token=...
      if (action === 'events' && req.method === 'GET') {
        const peer = authenticate(room, url.searchParams.get('peerId'), url.searchParams.get('token'));
        if (!peer) {
          sendJson(res, 401, { error: 'Sesión de sala inválida.' });
          return true;
        }

        if (peer.disconnectTimer) {
          clearTimeout(peer.disconnectTimer);
          peer.disconnectTimer = null;
        }
        if (peer.res && !peer.res.destroyed && !peer.res.writableEnded) {
          try { peer.res.end(); } catch {}
        }

        res.writeHead(200, {
          ...CORS_HEADERS,
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no',
          'X-Content-Type-Options': 'nosniff'
        });
        res.flushHeaders?.();
        peer.res = res;
        peer.disconnectedAt = null;
        room.updatedAt = Date.now();

        const urls = roomUrls(code);
        writeSse(res, 'room-state', {
          code,
          hostPeerId: room.hostPeerId,
          serverNowMs: Date.now(),
          ...urls,
          state: room.state,
          peers: peerList(room),
          messages: room.messages || []
        });

        if (!peer.announced) {
          peer.announced = true;
          broadcast(room, 'peer-joined', {
            peer: publicPeer(room, peer),
            hostPeerId: room.hostPeerId,
            peers: peerList(room)
          }, peer.peerId);
          if (peer.peerId !== room.hostPeerId) {
            emitSystemMessage(room, `${peer.name} se unió a la sala`);
          }
        }

        req.on('close', () => {
          if (peer.res !== res) return;
          peer.res = null;
          peer.disconnectedAt = Date.now();
          if (peer.disconnectTimer) clearTimeout(peer.disconnectTimer);
          peer.disconnectTimer = setTimeout(() => {
            if (!peer.res && rooms.get(code) === room) {
              removePeer(room, peer.peerId, 'disconnected');
            }
          }, DISCONNECT_GRACE_MS);
          peer.disconnectTimer.unref?.();
        });
        return true;
      }

      // Authenticated POST routes
      if (req.method !== 'POST') {
        sendJson(res, 405, { error: 'Método no permitido.' });
        return true;
      }

      const maxBytes = action === 'signal' ? 65_536 : 16_384;
      const body = await readJsonBody(req, maxBytes);
      const peer = authenticate(room, body.peerId, body.token);
      if (!peer) {
        sendJson(res, 401, { error: 'Sesión de sala inválida.' });
        return true;
      }

      room.updatedAt = Date.now();

      if (action === 'sync') {
        const now = Date.now();
        const incomingMedia = body.media ? sanitizeMedia(body.media) : null;
        const nextAction = VALID_ACTIONS.has(body.action) ? body.action : 'state';
        const prevPos = room.state.positionMs;
        const nextPos = Number.isFinite(Number(body.positionMs))
          ? Math.max(0, Math.floor(Number(body.positionMs)))
          : prevPos;
        const nextRate = Number.isFinite(Number(body.playbackRate))
          ? Math.min(2, Math.max(0.5, Number(body.playbackRate)))
          : 1;
        room.state = {
          playing: typeof body.playing === 'boolean' ? body.playing : room.state.playing,
          positionMs: nextPos,
          playbackRate: nextRate,
          media: incomingMedia || room.state.media,
          action: nextAction,
          actorPeerId: peer.peerId,
          actorName: peer.name,
          serverTimeMs: now
        };
        broadcast(room, 'sync', room.state, nextAction === 'heartbeat' ? peer.peerId : null);
        if (nextAction === 'pause') {
          emitSystemMessage(room, `${peer.name} pausó · ${formatShortTime(nextPos)}`);
        } else if (nextAction === 'play') {
          emitSystemMessage(room, `${peer.name} reanudó · ${formatShortTime(nextPos)}`);
        } else if (nextAction === 'seek') {
          emitSystemMessage(room, `${peer.name} saltó a ${formatShortTime(nextPos)}`);
        } else if (nextAction === 'media' && incomingMedia?.title) {
          emitSystemMessage(room, `${peer.name} puso ${incomingMedia.title}`);
        }
        sendJson(res, 200, { ok: true, state: room.state });
        return true;
      }

      if (action === 'chat') {
        if (typeof body.typing === 'boolean') {
          broadcast(room, 'typing', {
            peerId: peer.peerId,
            name: peer.name,
            typing: body.typing,
            timestampMs: Date.now()
          }, peer.peerId);
          sendJson(res, 200, { ok: true });
          return true;
        }
        if (typeof body.reaction === 'string' && body.reaction.trim()) {
          const emoji = body.reaction.trim();
          if (!VALID_REACTIONS.has(emoji)) {
            sendJson(res, 400, { error: 'Reacción inválida.' });
            return true;
          }
          const reaction = {
            id: randomBytes(4).toString('hex'),
            peerId: peer.peerId,
            name: peer.name,
            emoji,
            timestampMs: Date.now()
          };
          broadcast(room, 'reaction', reaction);
          sendJson(res, 200, { ok: true, reaction });
          return true;
        }
        const text = sanitizeString(body.text, 400);
        if (!text) {
          sendJson(res, 400, { error: 'Escribe un mensaje.' });
          return true;
        }
        const entry = appendMessage(room, {
          peerId: peer.peerId,
          name: peer.name,
          client: peer.client,
          text,
          system: false
        });
        broadcast(room, 'chat', entry);
        sendJson(res, 200, { ok: true, message: entry });
        return true;
      }

      if (action === 'signal') {
        const toPeerId = String(body.toPeerId || '');
        const signalType = String(body.signalType || '');
        if (!toPeerId || !VALID_SIGNALS.has(signalType) || !body.payload || typeof body.payload !== 'object') {
          sendJson(res, 400, { error: 'Señal WebRTC inválida.' });
          return true;
        }
        const target = room.peers.get(toPeerId);
        if (!target || !target.res) {
          sendJson(res, 404, { error: 'Participante destino no disponible.' });
          return true;
        }
        const delivered = writeSse(target.res, 'signal', {
          fromPeerId: peer.peerId,
          fromName: peer.name,
          signalType,
          payload: body.payload
        });
        sendJson(res, 200, { ok: delivered });
        return true;
      }

      if (action === 'voice') {
        if (typeof body.muted === 'boolean') peer.muted = body.muted;
        if (typeof body.speaking === 'boolean') peer.speaking = body.speaking && !peer.muted;
        if (typeof body.micAvailable === 'boolean') peer.micAvailable = body.micAvailable;
        broadcast(room, 'voice-state', {
          peerId: peer.peerId,
          muted: peer.muted,
          speaking: peer.speaking,
          micAvailable: peer.micAvailable,
          peers: peerList(room)
        });
        sendJson(res, 200, { ok: true });
        return true;
      }

      if (action === 'leave') {
        removePeer(room, peer.peerId, 'left');
        sendJson(res, 200, { ok: true });
        return true;
      }

      sendJson(res, 404, { error: 'Acción no encontrada.' });
      return true;
    } catch (error) {
      if (error?.status === 413) {
        sendJson(res, 413, { error: 'Solicitud demasiado grande.' });
      } else if (error?.status === 400) {
        sendJson(res, 400, { error: 'JSON inválido.' });
      } else {
        sendJson(res, 500, { error: 'Error interno en la sala.' });
      }
      return true;
    }
  };

  const close = () => {
    clearInterval(cleanupTimer);
    clearInterval(keepaliveTimer);
    for (const room of rooms.values()) {
      for (const peer of room.peers.values()) {
        if (peer.disconnectTimer) clearTimeout(peer.disconnectTimer);
        if (peer.res && !peer.res.destroyed && !peer.res.writableEnded) {
          try { peer.res.end(); } catch {}
        }
      }
    }
    rooms.clear();
  };

  return { handleRequest, close };
}
