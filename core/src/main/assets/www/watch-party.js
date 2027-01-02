(function () {
  "use strict";

  const DEFAULT_SERVER = "https://openrtv.cloud.hefesoft.com";
  const NAME_KEY = "openrtv_party_name_v1";
  const ICE_SERVERS = [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }
  ];
  const HEARTBEAT_MS = 3000;
  let lastClockOffsetMs = 0;
  const SPEAKING_INTERVAL_MS = 220;
  const SPEAKING_RMS_THRESHOLD = 0.032;
  const SPEAKING_SILENCE_MS = 650;
  const SUPPRESS_ECHO_MS = 1400;

  function detectClient() {
    if (window.AndroidTV) return "tv";
    if (window.AndroidMobile) return "mobile";
    if (window.RTVC_WEB_CONFIG?.desktop) return "desktop";
    return "web";
  }

  function normalizeOrigin(raw) {
    const value = String(raw || "").trim().replace(/\/+$/, "");
    if (!value) return "";
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" && url.protocol !== "http:") return "";
      return url.origin;
    } catch {
      return "";
    }
  }

  function getServerUrl() {
    const cfgOrigin = normalizeOrigin(window.RTVC_WEB_CONFIG?.watchPartyOrigin);
    if (cfgOrigin) return cfgOrigin;
    try {
      const mobileOrigin = normalizeOrigin(window.AndroidMobile?.getWatchPartyUrl?.());
      if (mobileOrigin) return mobileOrigin;
    } catch {}
    try {
      const tvOrigin = normalizeOrigin(window.AndroidTV?.getWatchPartyUrl?.());
      if (tvOrigin) return tvOrigin;
    } catch {}
    if (window.location && (window.location.protocol === "https:" || window.location.protocol === "http:")) {
      const host = window.location.hostname;
      if (host && host !== "appassets.androidplatform.net" && !host.endsWith("github.io")) {
        return window.location.origin;
      }
    }
    return DEFAULT_SERVER;
  }

  function normalizeCode(raw) {
    return String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
  }

  function defaultName(client) {
    if (client === "tv") return "TV Sala";
    if (client === "mobile") return "Móvil";
    if (client === "desktop") return "Escritorio";
    return "Invitado";
  }

  function getSavedName(client) {
    const c = client || detectClient();
    try {
      const stored = (localStorage.getItem(NAME_KEY) || "").trim();
      if (stored) return stored.slice(0, 28);
    } catch {}
    return defaultName(c);
  }

  function setSavedName(name) {
    const clean = String(name || "").trim().slice(0, 28);
    if (!clean) return;
    try { localStorage.setItem(NAME_KEY, clean); } catch {}
  }

  function computeTargetPositionMs(state, clockOffsetMs) {
    if (!state) return 0;
    const base = Number.isFinite(Number(state.positionMs)) ? Math.max(0, Number(state.positionMs)) : 0;
    if (!state.playing) return base;
    const serverTime = Number(state.serverTimeMs);
    if (!Number.isFinite(serverTime) || serverTime <= 0) return base;
    const offset = Number.isFinite(Number(clockOffsetMs)) ? Number(clockOffsetMs) : lastClockOffsetMs;
    const approxServerNow = Date.now() + offset;
    const elapsed = Math.max(0, Math.min(15000, approxServerNow - serverTime));
    const rate = Number.isFinite(Number(state.playbackRate)) ? Math.min(2, Math.max(0.5, Number(state.playbackRate))) : 1;
    return Math.floor(base + elapsed * rate);
  }

  function formatMs(ms) {
    const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }

  async function apiJson(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
    });
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok) {
      throw new Error(data?.error || `Error de conexión (${res.status})`);
    }
    return data;
  }

  async function inspectRoom(code, serverUrl) {
    const clean = normalizeCode(code);
    if (!clean || clean.length < 4) {
      throw new Error("Ingresa un código válido de sala.");
    }
    const base = normalizeOrigin(serverUrl) || getServerUrl();
    const t0 = Date.now();
    const data = await apiJson(`${base}/api/watch-party/rooms/${encodeURIComponent(clean)}`, { method: "GET" });
    if (Number.isFinite(Number(data?.serverNowMs))) {
      lastClockOffsetMs = Number(data.serverNowMs) - Math.round((t0 + Date.now()) / 2);
    }
    return data;
  }

  function ensureAudioContainer() {
    let container = document.getElementById("rtvc-party-audio");
    if (!container && document.body) {
      container = document.createElement("div");
      container.id = "rtvc-party-audio";
      container.hidden = true;
      container.setAttribute("aria-hidden", "true");
      document.body.appendChild(container);
    }
    return container;
  }

  function createSession(callbacks = {}) {
    let active = false;
    let baseUrl = getServerUrl();
    let code = "";
    let roomUrl = "";
    let deepLink = "";
    let peerId = "";
    let token = "";
    let myName = getSavedName();
    let isHost = false;
    let roomState = null;
    let peers = [];
    let messages = [];
    let eventSource = null;
    const typingPeers = new Map();
    const typingTimers = new Map();
    let lastTypingSentAt = 0;
    let lastTypingFlag = false;
    let clockOffsetMs = lastClockOffsetMs;
    let localStream = null;
    let micEnabled = false;
    let micAvailable = false;
    let speaking = false;
    let deafened = false;
    let suppressSyncUntil = 0;
    let heartbeatTimer = null;
    let audioContext = null;
    let speakingTimer = null;
    let lastSpokeAt = 0;
    let rtcReady = typeof window.RTCPeerConnection === "function";

    // Map<remotePeerId, { pc, audioEl, pendingIce, makingOffer, ignoreOffer, polite }>
    const peerConnections = new Map();

    const getSnapshot = () => ({
      active,
      code,
      roomUrl,
      deepLink,
      peerId,
      name: myName,
      isHost,
      micEnabled,
      micAvailable,
      speaking,
      deafened,
      rtcReady,
      serverUrl: baseUrl,
      peers: peers.map((p) => ({ ...p })),
      messages: messages.map((m) => ({ ...m })),
      typingPeers: [...typingPeers.values()].map((t) => t.name),
      state: roomState ? { ...roomState } : null
    });

    const emitState = () => {
      try { callbacks.onStateChange?.(getSnapshot()); } catch {}
    };

    const emitNotice = (text) => {
      if (!text) return;
      try { callbacks.onNotice?.(text); } catch {}
    };

    const emitError = (msg) => {
      if (!msg) return;
      try { callbacks.onError?.(msg); } catch {}
    };

    const postRoom = (suffix, body, useKeepalive = false) => {
      if (!active || !code || !peerId || !token) return Promise.resolve(null);
      return fetch(`${baseUrl}/api/watch-party/rooms/${encodeURIComponent(code)}/${suffix}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerId, token, ...body }),
        keepalive: useKeepalive
      }).catch(() => null);
    };

    const sendVoiceState = () => {
      if (!active) return;
      const myPeer = peers.find((p) => p.peerId === peerId);
      if (myPeer) {
        myPeer.muted = !micEnabled;
        myPeer.speaking = speaking && micEnabled;
        myPeer.micAvailable = micAvailable;
      }
      postRoom("voice", {
        muted: !micEnabled,
        speaking: speaking && micEnabled,
        micAvailable
      });
      emitState();
    };

    const stopSpeakingMonitor = () => {
      if (speakingTimer) {
        clearInterval(speakingTimer);
        speakingTimer = null;
      }
      if (audioContext) {
        try { audioContext.close(); } catch {}
        audioContext = null;
      }
      speaking = false;
    };

    const startSpeakingMonitor = () => {
      stopSpeakingMonitor();
      if (!localStream || !localStream.getAudioTracks().length) return;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      try {
        audioContext = new Ctx();
        const source = audioContext.createMediaStreamSource(localStream);
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        speakingTimer = setInterval(() => {
          if (!active || !micEnabled || !audioContext) {
            if (speaking) {
              speaking = false;
              sendVoiceState();
            }
            return;
          }
          if (audioContext.state === "suspended") {
            audioContext.resume().catch(() => {});
          }
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / data.length);
          const now = Date.now();
          if (rms >= SPEAKING_RMS_THRESHOLD) {
            lastSpokeAt = now;
            if (!speaking) {
              speaking = true;
              sendVoiceState();
            }
          } else if (speaking && now - lastSpokeAt > SPEAKING_SILENCE_MS) {
            speaking = false;
            sendVoiceState();
          }
        }, SPEAKING_INTERVAL_MS);
      } catch {
        // Ignore speaking monitor errors on restricted WebViews
      }
    };

    const unlockRemoteAudio = () => {
      for (const entry of peerConnections.values()) {
        if (entry.audioEl) {
          entry.audioEl.muted = deafened;
          if (!deafened && entry.audioEl.paused) {
            entry.audioEl.play().catch(() => {});
          }
        }
      }
    };

    const closePeerConnection = (remotePeerId) => {
      const entry = peerConnections.get(remotePeerId);
      if (!entry) return;
      try { entry.pc.close(); } catch {}
      if (entry.audioEl) {
        try {
          entry.audioEl.srcObject = null;
          entry.audioEl.remove();
        } catch {}
      }
      peerConnections.delete(remotePeerId);
    };

    const sendSignal = (toPeerId, signalType, payload) => {
      if (!active || !toPeerId || !payload) return;
      postRoom("signal", { toPeerId, signalType, payload });
    };

    const createOfferFor = async (remotePeerId, entry) => {
      if (!active || !entry || entry.pc.signalingState === "closed") return;
      try {
        entry.makingOffer = true;
        const offer = await entry.pc.createOffer();
        if (entry.pc.signalingState !== "stable" && entry.pc.signalingState !== "have-local-offer") return;
        await entry.pc.setLocalDescription(offer);
        sendSignal(remotePeerId, "offer", entry.pc.localDescription.toJSON
          ? entry.pc.localDescription.toJSON()
          : { type: entry.pc.localDescription.type, sdp: entry.pc.localDescription.sdp });
      } catch {
        // Will retry on next renegotiation or reconnect
      } finally {
        entry.makingOffer = false;
      }
    };

    const ensurePeerConnection = (remotePeerId, shouldOffer) => {
      if (!rtcReady || !remotePeerId || remotePeerId === peerId) return null;
      let entry = peerConnections.get(remotePeerId);
      if (entry) return entry;

      const pc = new window.RTCPeerConnection({ iceServers: ICE_SERVERS });
      entry = {
        pc,
        audioEl: null,
        pendingIce: [],
        makingOffer: false,
        ignoreOffer: false,
        polite: peerId > remotePeerId
      };
      peerConnections.set(remotePeerId, entry);

      const audioTrack = localStream?.getAudioTracks?.()[0] || null;
      if (audioTrack) {
        pc.addTrack(audioTrack, localStream);
      } else {
        try {
          pc.addTransceiver("audio", { direction: "recvonly" });
        } catch {
          // Legacy WebView fallback
        }
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendSignal(remotePeerId, "ice", ev.candidate.toJSON
            ? ev.candidate.toJSON()
            : { candidate: ev.candidate.candidate, sdpMid: ev.candidate.sdpMid, sdpMLineIndex: ev.candidate.sdpMLineIndex });
        }
      };

      pc.ontrack = (ev) => {
        const container = ensureAudioContainer();
        if (!container) return;
        let audioEl = entry.audioEl;
        if (!audioEl) {
          audioEl = document.createElement("audio");
          audioEl.autoplay = true;
          audioEl.playsInline = true;
          audioEl.dataset.peerId = remotePeerId;
          container.appendChild(audioEl);
          entry.audioEl = audioEl;
        }
        const stream = ev.streams && ev.streams[0] ? ev.streams[0] : new MediaStream([ev.track]);
        audioEl.srcObject = stream;
        audioEl.muted = deafened;
        audioEl.play().catch(() => {});
      };

      pc.onconnectionstatechange = () => {
        emitState();
      };
      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === "failed" && typeof pc.restartIce === "function" && !entry.polite) {
          try {
            pc.restartIce();
            createOfferFor(remotePeerId, entry);
          } catch {}
        }
      };

      if (shouldOffer) {
        createOfferFor(remotePeerId, entry);
      }
      return entry;
    };

    const handleSignal = async (data) => {
      const { fromPeerId, signalType, payload } = data || {};
      if (!fromPeerId || fromPeerId === peerId || !payload) return;
      const entry = ensurePeerConnection(fromPeerId, false);
      if (!entry) return;
      const pc = entry.pc;

      try {
        if (signalType === "offer" || signalType === "answer") {
          const offerCollision = signalType === "offer" && (entry.makingOffer || pc.signalingState !== "stable");
          entry.ignoreOffer = !entry.polite && offerCollision;
          if (entry.ignoreOffer) return;

          await pc.setRemoteDescription(new window.RTCSessionDescription(payload));
          while (entry.pendingIce.length) {
            const candidate = entry.pendingIce.shift();
            try { await pc.addIceCandidate(new window.RTCIceCandidate(candidate)); } catch {}
          }
          if (signalType === "offer") {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal(fromPeerId, "answer", pc.localDescription.toJSON
              ? pc.localDescription.toJSON()
              : { type: pc.localDescription.type, sdp: pc.localDescription.sdp });
          }
        } else if (signalType === "ice") {
          if (pc.remoteDescription && pc.remoteDescription.type) {
            try {
              await pc.addIceCandidate(new window.RTCIceCandidate(payload));
            } catch (err) {
              if (!entry.ignoreOffer) throw err;
            }
          } else {
            entry.pendingIce.push(payload);
          }
        }
      } catch {
        // Ignore transient signaling race conditions
      }
    };

    const syncPeerMesh = () => {
      if (!rtcReady) return;
      const remoteIds = new Set(peers.filter((p) => p.peerId !== peerId).map((p) => p.peerId));
      for (const existingId of [...peerConnections.keys()]) {
        if (!remoteIds.has(existingId)) closePeerConnection(existingId);
      }
      for (const remoteId of remoteIds) {
        ensurePeerConnection(remoteId, peerId < remoteId);
      }
    };

    const stopHeartbeat = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    const startHeartbeat = () => {
      stopHeartbeat();
      heartbeatTimer = setInterval(() => {
        if (!active || !isHost) return;
        const playback = callbacks.getPlaybackState?.();
        if (!playback || !playback.playing) return;
        postRoom("sync", {
          action: "heartbeat",
          playing: true,
          positionMs: Math.max(0, Math.floor(Number(playback.positionMs) || 0)),
          playbackRate: Number(playback.playbackRate) || 1,
          media: playback.media || undefined
        });
      }, HEARTBEAT_MS);
    };

    const connectEvents = () => {
      if (eventSource) {
        try { eventSource.close(); } catch {}
        eventSource = null;
      }
      const sseUrl = `${baseUrl}/api/watch-party/rooms/${encodeURIComponent(code)}/events` +
        `?peerId=${encodeURIComponent(peerId)}&token=${encodeURIComponent(token)}`;
      eventSource = new EventSource(sseUrl);

      eventSource.addEventListener("room-state", (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (Array.isArray(data.peers)) peers = data.peers;
          if (Array.isArray(data.messages)) messages = data.messages.slice(-80);
          if (data.hostPeerId) isHost = data.hostPeerId === peerId;
          if (Number.isFinite(Number(data.serverNowMs))) {
            clockOffsetMs = Number(data.serverNowMs) - Date.now();
            lastClockOffsetMs = clockOffsetMs;
          }
          if (data.roomUrl) roomUrl = data.roomUrl;
          if (data.deepLink) deepLink = data.deepLink;
          if (data.state) roomState = data.state;
          syncPeerMesh();
          emitState();
        } catch {}
      });

      eventSource.addEventListener("peer-joined", (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (Array.isArray(data.peers)) peers = data.peers;
          if (Array.isArray(data.messages)) messages = data.messages.slice(-80);
          if (data.hostPeerId) isHost = data.hostPeerId === peerId;
          syncPeerMesh();
          if (data.peer?.name) emitNotice(`${data.peer.name} se unió a la sala`);
          if (isHost) {
            const pb = callbacks.getPlaybackState?.();
            if (pb) {
              postRoom("sync", {
                action: "heartbeat",
                playing: Boolean(pb.playing),
                positionMs: Math.max(0, Math.floor(Number(pb.positionMs) || 0)),
                playbackRate: Number(pb.playbackRate) || 1,
                media: pb.media || undefined
              });
            }
          }
          emitState();
        } catch {}
      });

      eventSource.addEventListener("peer-left", (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (Array.isArray(data.peers)) peers = data.peers;
          if (Array.isArray(data.messages)) messages = data.messages.slice(-80);
          if (data.hostPeerId) isHost = data.hostPeerId === peerId;
          if (data.peerId) {
            closePeerConnection(data.peerId);
            clearTypingPeer(data.peerId, false);
          }
          if (data.name) emitNotice(`${data.name} salió de la sala`);
          emitState();
        } catch {}
      });

      eventSource.addEventListener("voice-state", (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (Array.isArray(data.peers)) peers = data.peers;
          emitState();
        } catch {}
      });

      eventSource.addEventListener("sync", (ev) => {
        try {
          const state = JSON.parse(ev.data);
          roomState = state;
          if (state.actorPeerId === peerId) {
            emitState();
            return;
          }
          suppressSyncUntil = Date.now() + SUPPRESS_ECHO_MS;
          const targetPosMs = computeTargetPositionMs(state, clockOffsetMs);
          if (state.action === "pause" && state.actorName) {
            emitNotice(`${state.actorName} pausó`);
          } else if (state.action === "play" && state.actorName) {
            emitNotice(`${state.actorName} reanudó`);
          } else if (state.action === "seek" && state.actorName) {
            emitNotice(`${state.actorName} saltó a ${formatMs(targetPosMs)}`);
          } else if (state.action === "media" && state.actorName && state.media?.title) {
            emitNotice(`${state.actorName} puso ${state.media.title}`);
          }
          try { callbacks.onRemoteSync?.(state, targetPosMs); } catch {}
          emitState();
        } catch {}
      });

      eventSource.addEventListener("signal", (ev) => {
        try {
          const data = JSON.parse(ev.data);
          handleSignal(data);
        } catch {}
      });

      eventSource.addEventListener("chat", (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (!msg || !msg.id) return;
          if (!messages.some((m) => m.id === msg.id)) {
            messages.push(msg);
            if (messages.length > 80) messages.splice(0, messages.length - 80);
          }
          if (msg.peerId && !msg.system) clearTypingPeer(msg.peerId, false);
          try { callbacks.onChat?.(msg); } catch {}
          emitState();
        } catch {}
      });

      eventSource.addEventListener("typing", (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (!data?.peerId || data.peerId === peerId) return;
          if (data.typing) {
            typingPeers.set(data.peerId, { name: data.name || "Invitado" });
            clearTimeout(typingTimers.get(data.peerId));
            typingTimers.set(data.peerId, setTimeout(() => {
              clearTypingPeer(data.peerId, true);
            }, 4000));
            emitState();
          } else {
            clearTypingPeer(data.peerId, true);
          }
        } catch {}
      });

      eventSource.addEventListener("reaction", (ev) => {
        try {
          const reaction = JSON.parse(ev.data);
          if (!reaction || !reaction.emoji) return;
          try { callbacks.onReaction?.(reaction); } catch {}
        } catch {}
      });
    };

    const cleanupLocal = () => {
      active = false;
      stopHeartbeat();
      stopSpeakingMonitor();
      if (eventSource) {
        try { eventSource.close(); } catch {}
        eventSource = null;
      }
      for (const remoteId of [...peerConnections.keys()]) {
        closePeerConnection(remoteId);
      }
      if (localStream) {
        try {
          localStream.getTracks().forEach((track) => track.stop());
        } catch {}
        localStream = null;
      }
      micEnabled = false;
      micAvailable = false;
      speaking = false;
      code = "";
      roomUrl = "";
      deepLink = "";
      peerId = "";
      token = "";
      isHost = false;
      peers = [];
      messages = [];
      for (const timer of typingTimers.values()) clearTimeout(timer);
      typingTimers.clear();
      typingPeers.clear();
      lastTypingSentAt = 0;
      lastTypingFlag = false;
      roomState = null;
    };

    const attachLocalTrackToPeers = async () => {
      const audioTrack = localStream?.getAudioTracks?.()[0];
      if (!audioTrack) return;
      for (const [remotePeerId, entry] of peerConnections.entries()) {
        const pc = entry.pc;
        if (pc.signalingState === "closed") continue;
        try {
          let sender = null;
          if (typeof pc.getTransceivers === "function") {
            const tx = pc.getTransceivers().find((t) =>
              t.sender?.track?.kind === "audio" || t.receiver?.track?.kind === "audio"
            );
            if (tx) {
              tx.direction = "sendrecv";
              sender = tx.sender;
            }
          }
          if (!sender && typeof pc.getSenders === "function") {
            sender = pc.getSenders().find((s) => s.track?.kind === "audio");
          }
          if (sender) {
            await sender.replaceTrack(audioTrack);
          } else {
            pc.addTrack(audioTrack, localStream);
          }
          await createOfferFor(remotePeerId, entry);
        } catch {}
      }
    };

    const enableMic = async () => {
      if (!active) return false;
      unlockRemoteAudio();
      if (localStream && localStream.getAudioTracks().length) {
        localStream.getAudioTracks().forEach((t) => { t.enabled = true; });
        micEnabled = true;
        micAvailable = true;
        startSpeakingMonitor();
        sendVoiceState();
        return true;
      }
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
        micAvailable = false;
        micEnabled = false;
        emitError("Este dispositivo no permite acceso al micrófono. Seguirás en modo solo escucha.");
        sendVoiceState();
        return false;
      }
      try {
        localStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          },
          video: false
        });
        micAvailable = true;
        micEnabled = true;
        await attachLocalTrackToPeers();
        startSpeakingMonitor();
        sendVoiceState();
        emitNotice("Micrófono activado");
        return true;
      } catch {
        micAvailable = false;
        micEnabled = false;
        emitError("No se pudo activar el micrófono. Seguirás escuchando a tus amigos.");
        sendVoiceState();
        return false;
      }
    };

    const toggleMic = async () => {
      if (!active) return false;
      unlockRemoteAudio();
      if (!localStream || !localStream.getAudioTracks().length) {
        return enableMic();
      }
      micEnabled = !micEnabled;
      localStream.getAudioTracks().forEach((t) => { t.enabled = micEnabled; });
      if (!micEnabled) speaking = false;
      sendVoiceState();
      emitNotice(micEnabled ? "Micrófono activo" : "Micrófono silenciado");
      return micEnabled;
    };

    const setDeafened = (value) => {
      deafened = Boolean(value);
      for (const entry of peerConnections.values()) {
        if (entry.audioEl) {
          entry.audioEl.muted = deafened;
          if (!deafened) entry.audioEl.play().catch(() => {});
        }
      }
      emitState();
    };

    const sendSync = ({ playing, positionMs, playbackRate = 1, media, action = "state", force = false } = {}) => {
      if (!active) return;
      if (!force && Date.now() < suppressSyncUntil) return;
      const payload = {
        action,
        playing: Boolean(playing),
        positionMs: Math.max(0, Math.floor(Number(positionMs) || 0)),
        playbackRate: Number(playbackRate) || 1
      };
      if (media) payload.media = media;
      roomState = {
        ...(roomState || {}),
        ...payload,
        media: media || roomState?.media || null,
        actorPeerId: peerId,
        actorName: myName,
        serverTimeMs: Date.now()
      };
      postRoom("sync", payload);
      emitState();
    };

    const applySessionData = (data, serverOrigin, name) => {
      baseUrl = serverOrigin;
      code = data.code;
      roomUrl = data.roomUrl || `${baseUrl}/sala/${code}`;
      deepLink = data.deepLink || `openrtv://party?code=${code}`;
      peerId = data.peerId;
      token = data.token;
      myName = name;
      isHost = Boolean(data.isHost);
      roomState = data.state || null;
      peers = Array.isArray(data.peers) ? data.peers : [];
      messages = Array.isArray(data.messages) ? data.messages.slice(-80) : [];
      active = true;
      connectEvents();
      startHeartbeat();
      emitState();
    };

    const createRoom = async ({ name, client, media, playing = false, positionMs = 0, serverUrl } = {}) => {
      leave();
      const c = client || detectClient();
      const cleanName = String(name || getSavedName(c)).trim().slice(0, 28) || defaultName(c);
      setSavedName(cleanName);
      const origin = normalizeOrigin(serverUrl) || getServerUrl();
      const t0 = Date.now();
      const data = await apiJson(`${origin}/api/watch-party/rooms`, {
        method: "POST",
        body: JSON.stringify({ name: cleanName, client: c, media, playing, positionMs })
      });
      if (Number.isFinite(Number(data?.serverNowMs))) {
        clockOffsetMs = Number(data.serverNowMs) - Math.round((t0 + Date.now()) / 2);
        lastClockOffsetMs = clockOffsetMs;
      }
      applySessionData(data, origin, cleanName);
      emitNotice(`Sala ${data.code} creada`);
      return getSnapshot();
    };

    const joinRoom = async ({ code: rawCode, name, client, serverUrl } = {}) => {
      const cleanCode = normalizeCode(rawCode);
      if (!cleanCode || cleanCode.length < 4) {
        throw new Error("Ingresa un código válido de sala.");
      }
      leave();
      const c = client || detectClient();
      const cleanName = String(name || getSavedName(c)).trim().slice(0, 28) || defaultName(c);
      setSavedName(cleanName);
      const origin = normalizeOrigin(serverUrl) || getServerUrl();
      const t0 = Date.now();
      const data = await apiJson(`${origin}/api/watch-party/rooms/${encodeURIComponent(cleanCode)}/join`, {
        method: "POST",
        body: JSON.stringify({ name: cleanName, client: c })
      });
      if (Number.isFinite(Number(data?.serverNowMs))) {
        clockOffsetMs = Number(data.serverNowMs) - Math.round((t0 + Date.now()) / 2);
        lastClockOffsetMs = clockOffsetMs;
      }
      applySessionData(data, origin, cleanName);
      emitNotice(`Te uniste a la sala ${data.code}`);
      if (data.state?.media) {
        suppressSyncUntil = Date.now() + SUPPRESS_ECHO_MS;
        try { callbacks.onRemoteSync?.(data.state, computeTargetPositionMs(data.state, clockOffsetMs)); } catch {}
      }
      return getSnapshot();
    };

    const leave = () => {
      if (active && code && peerId && token) {
        const leaveUrl = `${baseUrl}/api/watch-party/rooms/${encodeURIComponent(code)}/leave`;
        fetch(leaveUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ peerId, token }),
          keepalive: true
        }).catch(() => {});
      }
      cleanupLocal();
      emitState();
    };

    const getPeerDebugInfo = () => {
      const out = [];
      for (const [id, entry] of peerConnections.entries()) {
        out.push({
          peerId: id,
          connectionState: entry.pc.connectionState || "",
          iceConnectionState: entry.pc.iceConnectionState || "",
          signalingState: entry.pc.signalingState || "",
          hasRemoteAudio: Boolean(entry.audioEl?.srcObject)
        });
      }
      return out;
    };

    const clearTypingPeer = (targetPeerId, notify) => {
      if (!targetPeerId) return;
      const timer = typingTimers.get(targetPeerId);
      if (timer) {
        clearTimeout(timer);
        typingTimers.delete(targetPeerId);
      }
      if (typingPeers.delete(targetPeerId) && notify) emitState();
    };

    const sendTyping = (isTyping) => {
      if (!active) return;
      const flag = Boolean(isTyping);
      const now = Date.now();
      if (flag && lastTypingFlag && now - lastTypingSentAt < 1800) return;
      if (!flag && !lastTypingFlag) return;
      lastTypingFlag = flag;
      lastTypingSentAt = now;
      postRoom("chat", { typing: flag });
    };

    const sendChat = async (text) => {
      const clean = String(text || "").trim().slice(0, 400);
      if (!active || !clean) return false;
      lastTypingFlag = false;
      const res = await postRoom("chat", { text: clean });
      return Boolean(res && res.ok);
    };

    const sendReaction = async (emoji) => {
      const clean = String(emoji || "").trim();
      if (!active || !clean) return false;
      const res = await postRoom("chat", { reaction: clean });
      return Boolean(res && res.ok);
    };

    return {
      createRoom,
      joinRoom,
      leave,
      sendSync,
      sendChat,
      sendReaction,
      sendTyping,
      enableMic,
      toggleMic,
      setDeafened,
      unlockRemoteAudio,
      getSnapshot,
      getPeerDebugInfo,
      isActive: () => active
    };
  }

  window.RTVC_WATCH_PARTY = {
    detectClient,
    getServerUrl,
    normalizeCode,
    getSavedName,
    setSavedName,
    computeTargetPositionMs,
    formatMs,
    inspectRoom,
    createSession
  };
})();
