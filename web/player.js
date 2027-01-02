(() => {
  const api = window.RTVC_API;
  const community = window.RTVC_COMMUNITY;
  const device = window.RTVC_DEVICE;
  const basePath = window.RTVC_WEB_CONFIG.basePath || "/";
  const glyphs = {
    back: '<path d="m14 6-6 6 6 6M8 12h12"/>',
    play: '<path fill="currentColor" stroke="none" d="M8 4.8v14.4L20 12Z"/>',
    pause: '<path fill="currentColor" stroke="none" d="M7 5h3.5v14H7zM14 5h3.5v14H14z"/>',
    rewind: '<path d="M6 8V4m0 4h4M6 8a8 8 0 1 1-1 9"/>',
    forward: '<path d="M18 8V4m0 4h-4m4 0a8 8 0 1 0 1 9"/>',
    sound: '<path d="M11 5 6 9H3v6h3l5 4V5Zm4 4a4 4 0 0 1 0 6m2.5-8.5a7.5 7.5 0 0 1 0 11"/>',
    mute: '<path d="M11 5 6 9H3v6h3l5 4V5Zm5 4 5 6m0-6-5 6"/>',
    expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
    collapse: '<path d="M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5"/>',
    next: '<path fill="currentColor" stroke="none" d="m5 5 11 7-11 7z"/><path d="M19 6v12"/>',
    captions: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 10a2.2 2.2 0 1 0 0 4m7-4a2.2 2.2 0 1 0 0 4"/>',
    discussion: '<path d="M20 15a2 2 0 0 1-2 2H9l-5 4V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2zM8 9h8m-8 4h5"/>',
    episodes: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M7 3h10m-7 8 5 2.5-5 2.5z"/>',
    options: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    pip: '<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="11" width="6" height="5" rx="1"/>',
    cast: '<path d="M3 8V5h18v14h-6M3 12a7 7 0 0 1 7 7m-7-3a3 3 0 0 1 3 3m-3 0h.01"/>',
    friends: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    mic: '<rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8"/>',
    micOff: '<path d="m2 2 20 20M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V5a3 3 0 0 0-5.94-.6M17 16.95A7 7 0 0 1 5 12m14 0a7 7 0 0 1-.11 1.23M12 19v3M8 22h8"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    leave: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'
  };
  const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[name]}</svg>`;
  const control = (button, name, label) => {
    button.innerHTML = icon(name);
    button.setAttribute("aria-label", label);
    button.title = label;
  };
  const dialog = document.createElement("dialog");
  dialog.className = "web-watch";
  dialog.setAttribute("aria-labelledby", "web-watch-title");
  dialog.innerHTML = `
    <header class="web-watch-header">
      <button type="button" class="web-control" data-close autofocus aria-label="Volver" title="Volver">${icon("back")}</button>
      <div class="web-watch-copy">
        <h1 id="web-watch-title"></h1>
        <p class="web-watch-meta"></p>
      </div>
      <img src="${basePath}icons/openrtv-192.png" alt="" width="32" height="32">
    </header>
    <div class="web-watch-grid">
      <main class="web-screen">
        <div class="web-stage">
          <div class="web-media"></div>
          <div class="web-osd-heading" aria-hidden="true" hidden>
            <strong></strong><span></span>
          </div>
          <div class="web-player-controls" hidden>
            <div class="web-timeline" hidden>
              <div class="web-scrub-track">
                <input data-timeline type="range" min="0" max="1" value="0" step="1" aria-label="Posición de reproducción">
                <span class="web-scrub-time" aria-hidden="true" hidden></span>
              </div>
              <div class="web-timestamps" aria-hidden="true"><span data-elapsed></span><span data-duration></span></div>
            </div>
            <div class="web-transport" role="group" aria-label="Controles de reproducción">
              <div class="web-control-group">
                <button type="button" class="web-control web-control-play" data-toggle-play disabled aria-label="Reproducir" title="Reproducir">${icon("play")}</button>
                <button type="button" class="web-control web-skip" data-seek="-10" hidden aria-label="Retroceder 10 segundos" title="Retroceder 10 segundos">${icon("rewind")}<span aria-hidden="true">10</span></button>
                <button type="button" class="web-control web-skip" data-seek="10" hidden aria-label="Adelantar 10 segundos" title="Adelantar 10 segundos">${icon("forward")}<span aria-hidden="true">10</span></button>
                <button type="button" class="web-control" data-mute aria-label="Silenciar" title="Silenciar">${icon("sound")}</button>
                <input class="web-volume" data-volume type="range" min="0" max="100" value="100" aria-label="Volumen">
              </div>
              <div class="web-control-group">
                <label class="web-control web-caption-control" data-captions hidden title="Subtítulos">${icon("captions")}<select aria-label="Subtítulos"></select></label>
                <button type="button" class="web-control" data-next aria-label="Siguiente capítulo" title="Siguiente capítulo">${icon("next")}</button>
                <button type="button" class="web-control" data-fullscreen hidden aria-label="Pantalla completa" title="Pantalla completa">${icon("expand")}</button>
              </div>
            </div>
          </div>
          <section class="web-pause-panel" aria-label="En pausa" hidden>
            <p class="web-pause-state">En pausa</p>
            <p class="web-pause-description"></p>
            <div class="web-watch-tools">
              <button type="button" class="web-quiet" data-restart>Desde el inicio</button>
              <button type="button" class="web-quiet" data-pause-episodes aria-expanded="false" aria-controls="web-episodes" hidden>Capítulos</button>
              <button type="button" class="web-quiet" data-trailer hidden>Ver tráiler</button>
            </div>
          </section>
          <div class="web-loading" hidden><span class="web-spinner" aria-hidden="true"></span>
            <span role="status"></span><button type="button" class="web-primary" data-retry hidden>Reintentar</button>
          </div>
          <div class="web-party-toast" role="status" aria-live="polite" hidden></div>
        </div>
        <section class="web-up-next" aria-labelledby="web-next-heading" hidden>
          <div class="web-next-artwork" hidden></div>
          <div>
            <h2 id="web-next-heading">Siguiente capítulo</h2>
            <p class="web-next-title"></p>
            <p class="web-next-status"></p>
            <progress class="web-next-progress" max="8" value="0" aria-label="Tiempo para el siguiente capítulo" hidden></progress>
            <div class="web-watch-tools">
              <button type="button" class="web-primary" data-play-next>Reproducir ahora</button>
              <button type="button" class="web-quiet" data-cancel-next>Cancelar</button>
            </div>
          </div>
        </section>
        <div class="web-watch-info" role="group" aria-label="Acciones del video">
          <button type="button" class="web-action" data-party aria-expanded="false" aria-controls="web-party-panel">${icon("friends")} Ver con amigos</button>
          <button type="button" class="web-action" data-comments aria-expanded="false" aria-controls="web-discussion">${icon("discussion")} Comentarios</button>
          <button type="button" class="web-action" data-episode-menu aria-expanded="false" aria-controls="web-episodes" hidden>${icon("episodes")} Capítulos</button>
          <details class="web-extra-tools">
            <summary class="web-action" aria-label="Más opciones" title="Más opciones">${icon("options")}</summary>
            <div class="web-option-list">
              <button type="button" data-floating hidden>${icon("pip")} Ventana flotante</button>
              <button type="button" data-remote hidden>${icon("cast")} Enviar a TV</button>
            </div>
          </details>
        </div>
        <section id="web-party-panel" class="web-party-panel" aria-label="Ver con amigos" hidden></section>
        <p class="web-device-status" role="status"></p>
        <section id="web-episodes" class="web-episodes" aria-labelledby="web-episodes-title" hidden>
          <div class="web-panel-header">
            <h2 id="web-episodes-title">Capítulos</h2>
            <button type="button" class="web-quiet" data-episode-close aria-label="Cerrar capítulos">Cerrar</button>
          </div>
          <label class="web-select" data-season>Temporada <select></select></label>
          <ul class="web-episode-list"></ul>
        </section>
        <section class="web-synopsis" aria-labelledby="web-synopsis-title" hidden>
          <h2 id="web-synopsis-title">Descripción</h2>
          <p id="web-synopsis-text"></p>
          <button type="button" class="web-text-button" data-description aria-expanded="false" aria-controls="web-synopsis-text">Ver más</button>
        </section>
        <details class="web-cast" hidden>
          <summary>Reparto y dirección</summary>
          <ul></ul>
          <button type="button" class="web-quiet" data-full-info>Ver ficha completa</button>
        </details>
      </main>
      <div class="web-discussion-shade" aria-hidden="true" hidden></div>
      <aside id="web-discussion" class="web-discussion" aria-label="Comentarios" hidden></aside>
    </div>`;
  document.body.append(dialog);
  const find = (selector) => dialog.querySelector(selector);
  const screen = find(".web-screen");
  const panel = find(".web-discussion");
  const stage = find(".web-stage");
  const status = find(".web-loading");
  const stageLabel = status.querySelector("[role=status]");
  const retry = find("[data-retry]");
  const goBack = find("[data-close]");
  const partyBtn = find("[data-party]");
  const partyPanel = find("#web-party-panel");
  const partyToast = find(".web-party-toast");
  const comments = find("[data-comments]");
  const episodes = find("#web-episodes");
  const episodeMenu = find("[data-episode-menu]");
  const pauseEpisodes = find("[data-pause-episodes]");
  const seasonSelect = find("[data-season] select");
  const episodeList = find(".web-episode-list");
  const captions = find("[data-captions]");
  const captionSelect = captions.querySelector("select");
  const trailer = find("[data-trailer]");
  const restart = find("[data-restart]");
  const next = find("[data-next]");
  const synopsis = find(".web-synopsis");
  const synopsisText = find("#web-synopsis-text");
  const expandDescription = find("[data-description]");
  const options = find(".web-extra-tools");
  const optionsTrigger = options.querySelector("summary");
  const sheetShade = find(".web-discussion-shade");
  const cast = find(".web-cast");
  const upNext = find(".web-up-next");
  const seekButtons = Array.from(dialog.querySelectorAll("[data-seek]"));
  const deviceStatus = find(".web-device-status");
  const showDeviceStatus = (text) => { deviceStatus.textContent = text; };

  const compactDiscussion = matchMedia("(max-width: 939px), (max-height: 519px)");
  const fullscreen = find("[data-fullscreen]");
  const togglePlay = find("[data-toggle-play]");
  const controls = find(".web-player-controls");
  const pausePanel = find(".web-pause-panel");
  const heading = find(".web-osd-heading");
  const timeline = find("[data-timeline]");
  const timeGroup = find(".web-timeline");
  const scrubTime = find(".web-scrub-time");
  const mute = find("[data-mute]");
  const volume = find("[data-volume]");

  let content;
  let index;
  let media;
  let hls;
  let hlsScript;
  let generation = 0;
  let timeout;
  let returnFocus;
  let restarted = false;
  let progressBucket = 0;
  let watched = 0;
  let recorded = false;
  let viewInFlight = false;
  let lastPosition = null;
  let clearDeviceControls;
  let nextCountdown;
  let hideControlsTimer;
  let trailerReturn;
  let seasons = [];
  let scrubbing = false;
  let sound = { muted: false, volume: 1 };
  let partyToastTimer = null;
  let partyPendingSeekMs = null;
  let partyStartPaused = false;
  const partyApi = window.RTVC_WATCH_PARTY;

  const showPartyToast = (text) => {
    if (!text) return;
    clearTimeout(partyToastTimer);
    partyToast.textContent = text;
    partyToast.hidden = false;
    partyToastTimer = setTimeout(() => { partyToast.hidden = true; }, 3200);
  };

  const buildPartyMedia = () => {
    if (!content) return null;
    const item = current();
    return {
      itemId: String(content.itemId || ""),
      title: content.title || "Open RTV Colombia",
      subtitle: item.subtitle || content.subtitle || "",
      streamUrl: item.streamUrl || "",
      assetId: item.assetId || "",
      videoNodeId: item.videoNodeId || "",
      baseUrlHls: content.baseUrlHls || api.getBaseUrlHls(),
      cmsBaseUrl: content.cmsBaseUrl || api.getActiveCmsBaseUrl?.() || "",
      mediaType: content.mediaType || (content.isLive ? "live" : "video"),
      isLive: Boolean(content.isLive),
      artworkUrl: api.safeMediaUrl(item.artworkUrl || content.artworkUrl),
      episodeId: String(item.episodeId || ""),
      episodeTitle: item.episodeTitle || "",
      seasonTitle: item.seasonTitle || "",
      playlistIndex: Number(index) || 0,
      duration: item.duration || content.duration || ""
    };
  };

  const samePartyMedia = (remoteMedia) => {
    if (!remoteMedia || !content) return true;
    const item = current();
    const curItem = String(content.itemId || "");
    const remItem = String(remoteMedia.itemId || "");
    if (curItem && remItem && curItem !== remItem) return false;
    const curEp = String(item.episodeId || "");
    const remEp = String(remoteMedia.episodeId || "");
    if (curEp !== remEp) return false;
    const curStream = String(item.streamUrl || "");
    const remStream = String(remoteMedia.streamUrl || "");
    if (curStream && remStream && curStream !== remStream) return false;
    return true;
  };

  const applyRemotePartySync = (state, targetPosMs) => {
    if (!state) return;
    if (state.media && !samePartyMedia(state.media)) {
      const rem = state.media;
      const matchIdx = content?.playlist?.findIndex((ep) =>
        (rem.episodeId && String(ep.episodeId) === String(rem.episodeId)) ||
        (rem.videoNodeId && String(ep.videoNodeId) === String(rem.videoNodeId))
      );
      if (content && String(content.itemId) === String(rem.itemId) && matchIdx >= 0) {
        index = matchIdx;
        partyPendingSeekMs = targetPosMs;
        partyStartPaused = !state.playing;
        load(targetPosMs, !state.playing);
        return;
      }
      const nextPayload = {
        itemId: rem.itemId || "party",
        title: rem.title || "Open RTV Colombia",
        subtitle: rem.subtitle || "",
        artworkUrl: rem.artworkUrl || "",
        mediaType: rem.mediaType || "video",
        isLive: Boolean(rem.isLive),
        streamUrl: rem.streamUrl || "",
        assetId: rem.assetId || "",
        videoNodeId: rem.videoNodeId || "",
        baseUrlHls: rem.baseUrlHls || api.getBaseUrlHls(),
        cmsBaseUrl: rem.cmsBaseUrl || "",
        episodeId: rem.episodeId || "",
        resumePositionMs: targetPosMs,
        startPaused: !state.playing
      };
      trailerReturn = null;
      content = nextPayload;
      index = 0;
      screen.hidden = false;
      dialog.classList.remove("discussion-only");
      dialog.setAttribute("aria-labelledby", "web-watch-title");
      load(targetPosMs, !state.playing);
      return;
    }
    if (!media || media.readyState === 0) {
      partyPendingSeekMs = targetPosMs;
      partyStartPaused = !state.playing;
      return;
    }
    if (!content?.isLive && Number.isFinite(targetPosMs) && Number.isFinite(media.duration)) {
      const drift = Math.abs(media.currentTime * 1000 - targetPosMs);
      if (drift > 1800) {
        media.currentTime = Math.max(0, Math.min(media.duration, targetPosMs / 1000));
        updateTimeline();
      }
    }
    if (state.playing && media.paused) {
      media.play().catch(() => {});
    } else if (!state.playing && !media.paused) {
      media.pause();
    }
  };

  const partySession = partyApi ? partyApi.createSession({
    onStateChange: (snapshot) => renderPartyPanel(snapshot),
    onRemoteSync: applyRemotePartySync,
    onNotice: (text) => showPartyToast(text),
    onError: (msg) => showPartyToast(msg),
    getPlaybackState: () => {
      if (!content || !media) return null;
      return {
        playing: !media.paused && !media.ended,
        positionMs: clock(media.currentTime),
        playbackRate: media.playbackRate || 1,
        media: buildPartyMedia()
      };
    }
  }) : null;

  const clientIconLabel = (client) => client === "tv" ? "TV" : client === "mobile" ? "Móvil" : client === "desktop" ? "PC" : "Web";

  function renderPartyPanel(snap = partySession?.getSnapshot()) {
    if (!partyPanel || !partyBtn) return;
    const isActive = Boolean(snap?.active);
    partyBtn.classList.toggle("is-party-active", isActive);
    partyBtn.innerHTML = isActive
      ? `${icon("friends")} <span>Sala ${snap.code} · ${snap.peers.length}</span>`
      : `${icon("friends")} Ver con amigos`;

    if (partyPanel.hidden) return;
    if (!partySession) {
      partyPanel.innerHTML = `<p class="web-party-empty">Watch Party no disponible en este navegador.</p>`;
      return;
    }

    if (!isActive) {
      const savedName = partyApi.getSavedName();
      partyPanel.innerHTML = "";
      const wrap = document.createElement("div");
      wrap.className = "web-party-setup";
      wrap.innerHTML = `
        <div class="web-party-head">
          <div>
            <strong>Ver con amigos</strong>
            <small>Sincroniza la reproducción y habla por voz (WebRTC).</small>
          </div>
          <button type="button" class="web-quiet" data-party-close>Cerrar</button>
        </div>
        <div class="web-party-form">
          <label class="web-party-field">
            <span>Tu nombre</span>
            <input type="text" data-party-name maxlength="28" placeholder="Invitado" autocomplete="off">
          </label>
          <button type="button" class="web-primary" data-party-create>Crear sala</button>
        </div>
        <div class="web-party-divider">o únete con un código</div>
        <div class="web-party-form">
          <label class="web-party-field">
            <span>Código de sala</span>
            <input type="text" data-party-code maxlength="10" placeholder="K7M9P2" autocomplete="off" spellcheck="false">
          </label>
          <button type="button" class="web-quiet" data-party-join>Unirse</button>
        </div>
        <p class="web-party-error" data-party-error hidden></p>
      `;
      const nameInput = wrap.querySelector("[data-party-name]");
      const codeInput = wrap.querySelector("[data-party-code]");
      const errBox = wrap.querySelector("[data-party-error]");
      nameInput.value = savedName;
      const showErr = (msg) => {
        errBox.textContent = msg;
        errBox.hidden = !msg;
      };
      wrap.querySelector("[data-party-close]").onclick = () => togglePartyPanel(false);
      wrap.querySelector("[data-party-create]").onclick = async () => {
        showErr("");
        try {
          await partySession.createRoom({
            name: nameInput.value,
            media: buildPartyMedia(),
            playing: Boolean(media && !media.paused && !media.ended),
            positionMs: clock(media?.currentTime)
          });
        } catch (err) {
          showErr(err?.message || "No se pudo crear la sala.");
        }
      };
      wrap.querySelector("[data-party-join]").onclick = async () => {
        showErr("");
        try {
          await partySession.joinRoom({
            code: codeInput.value,
            name: nameInput.value
          });
        } catch (err) {
          showErr(err?.message || "No se pudo unir a la sala.");
        }
      };
      codeInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          wrap.querySelector("[data-party-join]").click();
        }
      });
      partyPanel.replaceChildren(wrap);
      return;
    }

    const wrap = document.createElement("div");
    wrap.className = "web-party-active";
    const head = document.createElement("div");
    head.className = "web-party-head";
    const titleBox = document.createElement("div");
    const codeStrong = document.createElement("strong");
    codeStrong.className = "web-party-code";
    codeStrong.textContent = `SALA · ${snap.code}`;
    const sub = document.createElement("small");
    sub.textContent = `${snap.peers.length} ${snap.peers.length === 1 ? "persona" : "personas"} · Voz WebRTC`;
    titleBox.append(codeStrong, sub);

    const headBtns = document.createElement("div");
    headBtns.className = "web-party-head-btns";
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "web-quiet";
    copyBtn.innerHTML = `${icon("copy")} Copiar enlace`;
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(snap.roomUrl);
        showPartyToast("Enlace de sala copiado");
      } catch {
        showPartyToast("Código: " + snap.code);
      }
    };
    const hideBtn = document.createElement("button");
    hideBtn.type = "button";
    hideBtn.className = "web-quiet";
    hideBtn.textContent = "Ocultar";
    hideBtn.onclick = () => togglePartyPanel(false);
    headBtns.append(copyBtn, hideBtn);
    head.append(titleBox, headBtns);

    const peersList = document.createElement("ul");
    peersList.className = "web-party-peers";
    snap.peers.forEach((peer) => {
      const li = document.createElement("li");
      li.className = "web-party-peer" + (peer.speaking ? " is-speaking" : "");
      const avatar = document.createElement("span");
      avatar.className = "web-party-avatar";
      avatar.textContent = (peer.name || "?").charAt(0).toUpperCase();
      const info = document.createElement("span");
      info.className = "web-party-peer-info";
      const nm = document.createElement("strong");
      nm.textContent = peer.name + (peer.peerId === snap.peerId ? " (Tú)" : "");
      const meta = document.createElement("small");
      meta.textContent = [clientIconLabel(peer.client), peer.isHost ? "Anfitrión" : "", peer.speaking ? "Hablando…" : (peer.muted ? "Silenciado" : "Mic activo")]
        .filter(Boolean).join(" · ");
      info.append(nm, meta);
      li.append(avatar, info);
      peersList.append(li);
    });

    const controlsBar = document.createElement("div");
    controlsBar.className = "web-party-controls";
    const micBtn = document.createElement("button");
    micBtn.type = "button";
    micBtn.className = snap.micEnabled ? "web-primary" : "web-quiet";
    micBtn.innerHTML = `${icon(snap.micEnabled ? "mic" : "micOff")} ${snap.micEnabled ? "Silenciar mic" : "Activar mic"}`;
    micBtn.onclick = () => { partySession.toggleMic(); };

    const deafBtn = document.createElement("button");
    deafBtn.type = "button";
    deafBtn.className = "web-quiet";
    deafBtn.setAttribute("aria-pressed", String(Boolean(snap.deafened)));
    deafBtn.innerHTML = `${icon(snap.deafened ? "mute" : "sound")} ${snap.deafened ? "Escuchar voces" : "Silenciar voces"}`;
    deafBtn.onclick = () => { partySession.setDeafened(!snap.deafened); };

    const leaveBtn = document.createElement("button");
    leaveBtn.type = "button";
    leaveBtn.className = "web-quiet web-party-leave";
    leaveBtn.innerHTML = `${icon("leave")} Salir de sala`;
    leaveBtn.onclick = () => {
      partySession.leave();
      showPartyToast("Saliste de la sala");
    };
    controlsBar.append(micBtn, deafBtn, leaveBtn);

    wrap.append(head, peersList, controlsBar);
    partyPanel.replaceChildren(wrap);
  }

  function togglePartyPanel(forceState) {
    const open = typeof forceState === "boolean" ? forceState : partyPanel.hidden;
    partyPanel.hidden = !open;
    partyBtn.setAttribute("aria-expanded", String(open));
    if (open) renderPartyPanel();
  }

  const sendPartySync = (action, extra = {}) => {
    if (!partySession?.isActive() || !content) return;
    partySession.sendSync({
      action,
      playing: typeof extra.playing === "boolean" ? extra.playing : Boolean(media && !media.paused && !media.ended),
      positionMs: typeof extra.positionMs === "number" ? extra.positionMs : clock(media?.currentTime),
      playbackRate: media?.playbackRate || 1,
      media: extra.media || buildPartyMedia(),
      force: Boolean(extra.force)
    });
  };

  const current = () => content.playlist?.[index] || content;
  const clock = (value) => Number.isFinite(value) ? Math.floor(value * 1000) : 0;
  const formatTime = (value) => {
    const elapsed = Math.floor(value || 0);
    const minutes = Math.floor(elapsed / 60);
    const seconds = String(elapsed % 60).padStart(2, "0");
    return minutes < 60 ? minutes + ":" + seconds :
      Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0") + ":" + seconds;
  };
  const canSeek = () => Boolean(media && !content?.isLive && Number.isFinite(media.duration) && media.duration > 0);
  function showControls() {
    clearTimeout(hideControlsTimer);
    stage.classList.remove("controls-quiet");
    if (media && !media.paused && media.tagName === "VIDEO") {
      hideControlsTimer = setTimeout(() => {
        if (!stage.contains(document.activeElement)) stage.classList.add("controls-quiet");
      }, 3500);
    }
  }
  function updateTimeline(value = media?.currentTime) {
    timeGroup.hidden = !canSeek();
    if (timeGroup.hidden) return;
    timeline.max = media.duration;
    timeline.value = value;
    const position = formatTime(value);
    const duration = formatTime(media.duration);
    timeGroup.style.setProperty("--seek-progress", (value / media.duration * 100) + "%");
    timeline.setAttribute("aria-valuetext", position + " de " + duration);
    find("[data-elapsed]").textContent = position;
    find("[data-duration]").textContent = duration;
  }
  function previewTime(event) {
    if (!canSeek()) return;
    const bounds = timeline.getBoundingClientRect();
    if (!bounds.width) return;
    const fraction = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    scrubTime.textContent = formatTime(fraction * media.duration);
    scrubTime.style.left = `clamp(25px, ${fraction * 100}%, calc(100% - 25px))`;
    scrubTime.hidden = false;
  }
  const isTrailer = () => String(content.itemId).startsWith("trailer:");
  const canDiscuss = () => !content.offlineDownload && !content.isLive && !isTrailer() && !document.body.classList.contains("kids-mode") && community.canDiscuss(content.itemId);
  const streamUrl = (item) => api.safeMediaUrl(item.streamUrl);
  const report = () => {
    if (!content || !media || content.isLive || isTrailer()) return;
    window.RTVC_MOBILE?.onPlaybackResult({
      itemId: content.itemId, episodeId: current().episodeId, episodeTitle: current().episodeTitle || current().subtitle,
      positionMs: clock(media.currentTime), durationMs: clock(media.duration),
      completed: media.ended, restartedFromBeginning: restarted
    });
  };
  const message = (value, failed = false) => {
    clearTimeout(timeout);
    stageLabel.textContent = value;
    status.hidden = !value;
    status.classList.toggle("failed", failed);
    retry.hidden = !failed;
  };
  const waitForVideo = (request) => {
    message("Cargando " + content.title + "…");
    timeout = setTimeout(() => {
      if (request === generation) {
        media?.pause();
        message("La señal está tardando en responder.", true);
      }
    }, 20000);
  };
  const cancelNext = () => {
    clearInterval(nextCountdown);
    upNext.hidden = true;
    upNext.querySelector("progress").hidden = true;
  };
  const release = () => {
    cancelNext();
    clearDeviceControls?.();
    clearDeviceControls = null;
    showDeviceStatus("");
    seekButtons.forEach((button) => { button.hidden = true; });
    clearTimeout(timeout);
    clearTimeout(hideControlsTimer);
    scrubbing = false;
    scrubTime.hidden = true;
    controls.hidden = pausePanel.hidden = heading.hidden = timeGroup.hidden = true;
    stage.classList.remove("controls-quiet");
    hls?.destroy();
    hls = null;
    if (media) {
      media.pause();
      media.removeAttribute("src");
      media.load();
      media.remove();
      media = null;
    }
    captions.hidden = true;
    fullscreen.hidden = true;
    togglePlay.disabled = true;
  };

  function openDialog() {
    if (dialog.open) return;
    returnFocus = document.activeElement;
    window.RTVC_MOBILE?.releaseBackgroundPreview();
    dialog.showModal();
    document.body.classList.add("web-dialog-open");
  }
  function closeComments() {
    if (screen.hidden) {
      dialog.close();
      return;
    }
    panel.hidden = true;
    setDiscussionLayout();
    dialog.classList.remove("with-discussion");
    panel.replaceChildren();
    comments.setAttribute("aria-expanded", "false");
    if (!comments.hidden) comments.focus();
  }
  function setDiscussionLayout() {
    const sheet = !screen.hidden && !panel.hidden && compactDiscussion.matches;
    if (sheet && !dialog.classList.contains("discussion-sheet")) dialog.scrollTop = 0;
    dialog.classList.toggle("discussion-sheet", sheet);
    sheetShade.hidden = !sheet;
    screen.inert = sheet;
    find(".web-watch-header").inert = sheet;
    updateSheetPosition();
  }
  function updateSheetPosition() {
    if (dialog.classList.contains("discussion-sheet")) {
      panel.style.setProperty("--web-sheet-top", (stage.getBoundingClientRect().bottom + 8) + "px");
    }
  }
  new ResizeObserver(updateSheetPosition).observe(stage);
  compactDiscussion.addEventListener("change", () => {
    setDiscussionLayout();
    if (screen.inert && !panel.contains(document.activeElement)) panel.querySelector("h2")?.focus();
  });

  function showComments(title) {
    panel.hidden = false;
    dialog.classList.add("with-discussion");
    comments.setAttribute("aria-expanded", "true");
    setDiscussionLayout();
    community.discussion(panel, title, closeComments, { showTitle: screen.hidden });
  }
  function openTitleComments(title) {
    openDialog();
    dialog.classList.add("discussion-only");
    screen.hidden = true;
    dialog.setAttribute("aria-label", "Comentarios de " + title.title);
    dialog.removeAttribute("aria-labelledby");
    showComments(title);
  }

  function seekBy(seconds) {
    if (!canSeek()) return;
    cancelNext();
    const targetSec = Math.max(0, Math.min(media.duration, media.currentTime + seconds));
    media.currentTime = targetSec;
    updateTimeline();
    showControls();
    sendPartySync("seek", { positionMs: Math.floor(targetSec * 1000) });
  }

  function offerNext() {
    const entry = content.playlist?.[index + 1];
    if (!entry) return;
    cancelNext();
    const art = upNext.querySelector(".web-next-artwork");
    const artwork = api.safeMediaUrl(entry.artworkUrl || content.artworkUrl);
    art.hidden = !artwork;
    art.replaceChildren();
    if (artwork) {
      const picture = new Image();
      picture.alt = "";
      picture.src = artwork;
      art.append(picture);
    }
    upNext.querySelector(".web-next-title").textContent = entry.episodeTitle || entry.subtitle || "";
    upNext.hidden = false;
    const status = upNext.querySelector(".web-next-status");
    if (!panel.hidden || document.hidden) {
      status.textContent = "";
      return;
    }
    const deadline = performance.now() + 8000;
    const progress = upNext.querySelector("progress");
    progress.hidden = false;
    const tick = () => {
      const seconds = (deadline - performance.now()) / 1000;
      const remaining = Math.ceil(seconds);
      progress.value = Math.min(8, Math.max(0, 8 - seconds));
      if (remaining > 0) status.textContent = "Reproducción en " + remaining + " s";
      else changeEpisode(index + 1);
    };
    tick();
    nextCountdown = setInterval(tick, 250);
  }

  function showCast() {
    const people = content.cast || [];
    cast.hidden = !people.length || isTrailer();
    cast.open = false;
    cast.querySelector("ul").replaceChildren(...people.map((person) => {
      const li = document.createElement("li");
      const photo = api.safeMediaUrl(person.photoUrl);
      if (photo) {
        const img = document.createElement("img");
        img.alt = "";
        img.loading = "lazy";
        img.src = photo;
        li.append(img);
      }
      const label = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = person.name;
      const role = document.createElement("small");
      role.textContent = person.role;
      label.append(name, role);
      li.append(label);
      return li;
    }));
  }

  function playerInfo() {
    const item = current();
    find("#web-watch-title").textContent = content.title;
    const meta = [content.year, item.subtitle || content.subtitle, item.duration || content.duration]
      .filter(Boolean).join(" · ");
    find(".web-watch-meta").textContent = meta;
    heading.querySelector("strong").textContent = content.title;
    heading.querySelector("span").textContent = meta;
    control(goBack, "back", trailerReturn ? "Volver al video" : "Volver");
    const text = item.episodeSynopsis || content.synopsis;
    pausePanel.querySelector(".web-pause-description").textContent = text || "";
    synopsis.hidden = !text;
    synopsisText.textContent = text || "";
    setDescriptionExpanded(false);
    options.open = false;
    showCast();
    comments.hidden = !canDiscuss();
    restart.hidden = content.isLive;
    next.hidden = !content.playlist?.[index + 1];
    trailer.hidden = !content.trailerAssetId || isTrailer();
    episodeMenu.hidden = (content.playlist?.length || 0) < 2;
    pauseEpisodes.hidden = episodeMenu.hidden;
    closeEpisodes(false);
  }

  function renderEpisodes() {
    const season = seasons[Number(seasonSelect.value)];
    episodeList.replaceChildren(...season.episodes.map(({ entry, number }) => {
      const row = document.createElement("li");
      const select = document.createElement("button");
      select.type = "button";
      select.className = "web-episode-button";
      const artwork = api.safeMediaUrl(entry.artworkUrl);
      if (artwork) {
        const image = new Image();
        image.src = artwork;
        image.alt = "";
        image.loading = "lazy";
        select.append(image);
      }
      const details = document.createElement("span");
      const title = document.createElement("strong");
      title.textContent = entry.episodeTitle || entry.subtitle || "Capítulo " + (number + 1);
      const meta = document.createElement("small");
      meta.textContent = [entry.episodeNumber && "Capítulo " + entry.episodeNumber, entry.duration]
        .filter(Boolean).join(" · ");
      if (number === index) {
        select.setAttribute("aria-current", "true");
        meta.textContent += (meta.textContent ? " · " : "") + "En reproducción";
      }
      details.append(title, meta);
      if (entry.episodeSynopsis) {
        const text = document.createElement("span");
        text.className = "web-episode-synopsis";
        text.textContent = entry.episodeSynopsis;
        details.append(text);
      }
      select.append(details);
      select.onclick = () => {
        closeEpisodes();
        changeEpisode(number);
      };
      row.append(select);
      return row;
    }));
  }

  function openEpisodes() {
    const groups = new Map();
    content.playlist.forEach((entry, number) => {
      const key = entry.seasonId || entry.seasonTitle || "";
      if (!groups.has(key)) groups.set(key, { title: entry.seasonTitle, episodes: [] });
      groups.get(key).episodes.push({ entry, number });
    });
    seasons = [...groups.values()];
    seasonSelect.replaceChildren(...seasons.map((season, number) =>
      new Option(season.title || "Temporada " + (number + 1), number)
    ));
    seasonSelect.value = String(seasons.findIndex((season) => season.episodes.some((entry) => entry.number === index)));
    find("[data-season]").hidden = seasons.length < 2 && !seasons[0].title;
    renderEpisodes();
    episodes.hidden = false;
    episodeMenu.setAttribute("aria-expanded", "true");
    pauseEpisodes.setAttribute("aria-expanded", "true");
    episodeList.querySelector("[aria-current]")?.focus();
  }

  function closeEpisodes(restoreFocus = true) {
    episodes.hidden = true;
    episodeMenu.setAttribute("aria-expanded", "false");
    pauseEpisodes.setAttribute("aria-expanded", "false");
    if (restoreFocus && !episodeMenu.hidden) (pausePanel.hidden ? episodeMenu : pauseEpisodes).focus();
  }

  const hlsLibrary = () => {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (!hlsScript) {
      hlsScript = new Promise((resolve) => {
        const script = document.createElement("script");
        script.src = window.RTVC_WEB_CONFIG.hls || "/hls.light.min.js";
        script.onload = () => resolve(window.Hls);
        script.onerror = () => {
          hlsScript = null;
          script.remove();
          resolve(null);
        };
        document.head.append(script);
      });
    }
    return hlsScript;
  };
  const languageNames = new Intl.DisplayNames(["es"], { type: "language", fallback: "none" });
  function updateCaptions(target) {
    const streamHasSubtitles = Boolean(hls?.subtitleTracks.length);
    const tracks = streamHasSubtitles ? hls.subtitleTracks : Array.from(target.textTracks).filter(
      (track) => ["captions", "subtitles"].includes(track.kind)
    );
    const active = streamHasSubtitles ? hls.subtitleTrack : tracks.findIndex((track) => track.mode === "showing");
    captionSelect.replaceChildren(new Option("Desactivados", -1));
    tracks.forEach((track, idx) => {
      const lang = track.lang || track.language;
      let language;
      try { if (lang) language = languageNames.of(lang); } catch {}
      captionSelect.append(new Option(track.name || track.label || language || "Subtítulos " + (idx + 1), idx));
    });
    captionSelect.value = active;
    captions.hidden = !tracks.length;
    captionSelect.onchange = () => {
      const selected = Number(captionSelect.value);
      if (streamHasSubtitles) {
        hls.subtitleDisplay = selected >= 0;
        hls.subtitleTrack = selected;
      } else {
        tracks.forEach((track, idx) => { track.mode = idx === selected ? "showing" : "disabled"; });
      }
    };
  }

  async function load(positionMs = 0, startPaused = false) {
    const request = ++generation;
    release();
    restarted = false;
    progressBucket = Math.floor(positionMs / 15000);
    lastPosition = null;
    const item = current();
    playerInfo();
    const target = document.createElement(content.mediaType === "audio" ? "audio" : "video");
    media = target;
    target.controls = target.tagName === "AUDIO";
    target.muted = sound.muted;
    target.volume = sound.volume;
    target.playsInline = true;
    target.preload = "metadata";
    mute.hidden = volume.hidden = target.tagName === "AUDIO";
    const updateMute = () => {
      if (media !== target) return;
      sound = { muted: target.muted, volume: target.volume };
      volume.value = target.volume * 100;
      control(mute, target.muted ? "mute" : "sound", target.muted ? "Activar sonido" : "Silenciar");
    };
    updateMute();
    target.addEventListener("volumechange", updateMute);
    if (target.tagName === "VIDEO") {
      target.tabIndex = 0;
      target.setAttribute("aria-label", "Video: " + content.title);
      target.addEventListener("click", togglePlayback);
      fullscreen.hidden = !((document.fullscreenEnabled && stage.requestFullscreen) || target.webkitEnterFullscreen);
    }
    const updatePlay = () => {
      if (request !== generation || media !== target) return;
      togglePlay.disabled = target.readyState === 0;
      const paused = target.paused;
      control(togglePlay, paused ? "play" : "pause", paused ? "Reproducir" : "Pausar");
      if (!paused && pausePanel.contains(document.activeElement)) togglePlay.focus();
      pausePanel.hidden = !paused || target.ended || target.readyState === 0 || content.isLive || isTrailer();
      showControls();
    };
    ["loadedmetadata", "play", "pause", "ended"].forEach((name) => target.addEventListener(name, updatePlay));
    const artwork = api.safeMediaUrl(item.artworkUrl || content.artworkUrl);
    target.poster = artwork;
    stage.style.backgroundImage = artwork ? `linear-gradient(#05081166, #050811d9), url(${JSON.stringify(artwork)})` : "";
    stage.classList.toggle("audio", target.tagName === "AUDIO");
    find(".web-media").append(target);
    const active = () => request === generation;
    const fail = () => { if (active()) message("No se pudo reproducir esta señal.", true); };
    const play = () => {
      if (startPaused) return;
      target.play().catch((error) => {
        if (active() && error.name === "NotAllowedError") message("");
      });
    };
    waitForVideo(request);
    target.addEventListener("loadedmetadata", () => {
      if (!active()) return;
      const effectivePos = partyPendingSeekMs !== null ? partyPendingSeekMs : positionMs;
      const effectivePaused = partyPendingSeekMs !== null ? partyStartPaused : startPaused;
      partyPendingSeekMs = null;
      partyStartPaused = false;
      if (!content.isLive && effectivePos > 0) {
        const resume = effectivePos / 1000;
        target.currentTime = Number.isFinite(target.duration) ? Math.min(resume, Math.max(0, target.duration - 1)) : resume;
      }
      updateCaptions(target);
      updateTimeline();
      controls.hidden = false;
      heading.hidden = target.tagName !== "VIDEO";
      if (effectivePaused) {
        target.pause();
        message("");
      }
      seekButtons.forEach((button) => { button.hidden = content.isLive || !Number.isFinite(target.duration); });
      clearDeviceControls?.();
      clearDeviceControls = device.mediaControls(target, {
        title: content.title, subtitle: item.subtitle || content.subtitle || "",
        artwork, isLive: content.isLive
      }, {
        floating: find("[data-floating]"), remote: find("[data-remote]"), status: showDeviceStatus,
        skip: seekBy, next: content.playlist?.[index + 1] && (() => changeEpisode(index + 1))
      });
    });
    target.addEventListener("playing", () => {
      if (!active()) return;
      message("");
    });
    target.addEventListener("waiting", () => { if (active() && !target.paused) waitForVideo(request); });
    target.addEventListener("error", fail);
    target.addEventListener("pause", () => {
      if (!active()) return;
      lastPosition = null;
      report();
      if (!status.classList.contains("failed") && target.readyState >= 2) message("");
    });
    target.addEventListener("seeked", () => { lastPosition = null; });
    target.addEventListener("ended", () => {
      if (!active()) return;
      if (trailerReturn) return finishTrailer();
      report();
      offerNext();
    });
    target.addEventListener("timeupdate", () => {
      if (active() && !scrubbing) updateTimeline();
      if (!active() || target.paused || target.seeking) return;
      const time = target.currentTime;
      const bucket = Math.floor(time / 15);
      if (bucket !== progressBucket) {
        progressBucket = bucket;
        report();
      }
      const delta = lastPosition === null ? 0 : time - lastPosition;
      lastPosition = time;
      if (delta > 0 && delta <= 1.5) watched += delta / Math.max(1, target.playbackRate);
      if (watched >= 30 && !recorded && !viewInFlight && content.rankedPlayback && content.mediaType === "video") {
        viewInFlight = true;
        community.recordView(content.itemId).then(() => { if (active()) recorded = true; })
          .catch(() => { if (active()) watched = 25; })
          .finally(() => { if (active()) viewInFlight = false; });
      }
    });
    target.addEventListener("durationchange", () => { if (active()) updateTimeline(); });
    target.textTracks?.addEventListener("addtrack", () => { if (active()) updateCaptions(target); });
    target.textTracks?.addEventListener("change", () => { if (active()) updateCaptions(target); });

    try {
      const direct = streamUrl(item);
      const asset = !direct && (item.assetId || (item.videoNodeId && await api.getEpisodeAssetId(item.videoNodeId)));
      if (!active()) return;
      const source = direct || (asset && api.safeMediaUrl(
        (content.baseUrlHls || api.getBaseUrlHls()).replace("[node:field_asset_id]", encodeURIComponent(asset))
      ));
      if (!source) return fail();
      const isHls = /\.m3u8(?:$|[?#])/i.test(source);
      const nativeHls = isHls && target.canPlayType("application/vnd.apple.mpegurl");
      const Hls = isHls && (content.offlineDownload || !nativeHls) ? await hlsLibrary() : null;
      if (!active()) return;
      if (Hls?.isSupported()) {
        hls = new Hls({ capLevelToPlayerSize: true });
        hls.on(Hls.Events.MANIFEST_PARSED, play);
        hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => updateCaptions(target));
        hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, () => updateCaptions(target));
        hls.on(Hls.Events.ERROR, (_, error) => { if (error.fatal) fail(); });
        hls.loadSource(source);
        hls.attachMedia(target);
      } else {
        if (isHls && !nativeHls) return fail();
        target.src = source;
        play();
      }
    } catch {
      fail();
    }
  }

  function changeEpisode(number) {
    if (!content.playlist?.[number] || number === index) return;
    report();
    index = number;
    viewInFlight = false;
    load();
    sendPartySync("media", { playing: true, positionMs: 0, force: true });
  }
  function playMedia(json) {
    const payload = typeof json === "string" ? JSON.parse(json) : json;
    report();
    trailerReturn = null;
    content = payload;
    index = payload.playlistIndex ?? 0;
    watched = 0;
    recorded = false;
    viewInFlight = false;
    openDialog();
    dialog.classList.remove("discussion-only");
    dialog.removeAttribute("aria-label");
    dialog.setAttribute("aria-labelledby", "web-watch-title");
    screen.hidden = false;
    closeComments();
    goBack.focus();
    load(payload.resumePositionMs, Boolean(payload.startPaused));
    if (payload.watchParty && partySession) {
      const wp = payload.watchParty;
      togglePartyPanel(true);
      const startTask = wp.mode === "join" && wp.code
        ? partySession.joinRoom({ code: wp.code, name: wp.name, serverUrl: wp.serverUrl })
        : partySession.createRoom({
            name: wp.name,
            media: buildPartyMedia(),
            playing: !payload.startPaused,
            positionMs: Number(payload.resumePositionMs) || 0,
            serverUrl: wp.serverUrl
          });
      startTask.catch((err) => showPartyToast(err?.message || "No se pudo abrir la sala."));
    } else if (partySession?.isActive()) {
      sendPartySync("media", { playing: !payload.startPaused, positionMs: Number(payload.resumePositionMs) || 0, force: true });
    }
  }

  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    report();
    if (partySession?.isActive()) partySession.leave();
    partyPanel.hidden = true;
    partyBtn.setAttribute("aria-expanded", "false");
    partyToast.hidden = true;
    generation++;
    release();
    content = null;
    trailerReturn = null;
    panel.replaceChildren();
    panel.hidden = true;
    setDiscussionLayout();
    dialog.classList.remove("with-discussion", "discussion-only");
    document.body.classList.remove("web-dialog-open");
    if (returnFocus?.isConnected) returnFocus.focus();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !dialog.open && !document.getElementById("detail-modal")?.hidden) {
      window.RTVC_MOBILE?.handleBack();
    }
  });
  window.addEventListener("pagehide", report);
  dialog.addEventListener("cancel", (event) => {
    if (options.open) {
      event.preventDefault();
      options.open = false;
      optionsTrigger.focus();
    } else if (trailerReturn) {
      event.preventDefault();
      finishTrailer();
    } else if (!episodes.hidden && !screen.hidden) {
      event.preventDefault();
      closeEpisodes();
    } else if (!panel.hidden && !screen.hidden) {
      event.preventDefault();
      closeComments();
    }
  });
  sheetShade.onclick = closeComments;
  const updateDescriptionButton = () => {
    expandDescription.hidden = !synopsis.classList.contains("expanded") &&
      synopsisText.scrollHeight <= synopsisText.clientHeight;
  };
  function setDescriptionExpanded(expanded) {
    synopsis.classList.toggle("expanded", expanded);
    expandDescription.setAttribute("aria-expanded", String(expanded));
    expandDescription.textContent = expanded ? "Ver menos" : "Ver más";
    updateDescriptionButton();
  }
  new ResizeObserver(updateDescriptionButton).observe(synopsisText);
  expandDescription.onclick = () => setDescriptionExpanded(!synopsis.classList.contains("expanded"));
  dialog.addEventListener("click", (event) => {
    if (!options.open) return;
    if (!options.contains(event.target) || event.target.closest(".web-option-list button")) {
      options.open = false;
      if (options.contains(event.target)) optionsTrigger.focus();
    }
  });
  function togglePlayback() {
    if (!media || togglePlay.disabled) return;
    if (media.paused) {
      media.play().catch(() => showDeviceStatus("No se pudo reanudar la reproducción."));
      sendPartySync("play", { playing: true });
    } else {
      media.pause();
      sendPartySync("pause", { playing: false });
    }
  }
  togglePlay.onclick = togglePlayback;
  mute.onclick = () => { if (media) media.muted = !media.muted; };
  volume.oninput = () => {
    if (!media) return;
    media.volume = Number(volume.value) / 100;
    if (media.volume > 0) media.muted = false;
  };
  timeline.addEventListener("pointerdown", (event) => { scrubbing = true; previewTime(event); });
  timeline.addEventListener("pointermove", previewTime);
  timeline.addEventListener("pointerleave", () => { scrubTime.hidden = true; });
  timeline.addEventListener("pointerup", (event) => {
    scrubbing = false;
    if (event.pointerType !== "mouse") scrubTime.hidden = true;
  });
  timeline.addEventListener("pointercancel", () => { scrubbing = false; scrubTime.hidden = true; updateTimeline(); });
  timeline.addEventListener("input", () => updateTimeline(Number(timeline.value)));
  timeline.addEventListener("change", () => {
    if (!canSeek()) return;
    cancelNext();
    const targetSec = Number(timeline.value);
    media.currentTime = targetSec;
    updateTimeline();
    showControls();
    sendPartySync("seek", { positionMs: Math.floor(targetSec * 1000) });
  });
  stage.addEventListener("pointermove", showControls, { passive: true });
  stage.addEventListener("focusin", showControls);
  stage.addEventListener("focusout", showControls);
  stage.addEventListener("keydown", (event) => {
    if (event.target !== media || event.altKey || event.ctrlKey || event.metaKey) return;
    if ([" ", "Enter", "k", "MediaPlayPause"].includes(event.key)) {
      event.preventDefault();
      if (!event.repeat) togglePlayback();
    } else if (["ArrowLeft", "ArrowRight"].includes(event.key) && canSeek()) {
      event.preventDefault();
      seekBy(event.key === "ArrowLeft" ? -10 : 10);
    }
  });
  fullscreen.onclick = async () => {
    if (!media) return;
    try {
      if (document.fullscreenElement === stage) await document.exitFullscreen();
      else if (document.fullscreenEnabled && stage.requestFullscreen) await stage.requestFullscreen();
      else media.webkitEnterFullscreen?.();
    } catch {
      showDeviceStatus("No se pudo abrir la pantalla completa.");
    }
  };
  document.addEventListener("fullscreenchange", () => {
    const expanded = document.fullscreenElement === stage;
    control(fullscreen, expanded ? "collapse" : "expand", expanded ? "Salir de pantalla completa" : "Pantalla completa");
    showControls();
  });
  goBack.onclick = () => trailerReturn ? finishTrailer() : dialog.close();
  retry.onclick = () => {
    viewInFlight = false;
    load(clock(media?.currentTime) || content.resumePositionMs);
  };
  seekButtons.forEach((button) => { button.onclick = () => seekBy(Number(button.dataset.seek)); });
  find("[data-play-next]").onclick = () => changeEpisode(index + 1);
  find("[data-cancel-next]").onclick = () => {
    cancelNext();
    next.focus();
  };
  find("[data-full-info]").onclick = () => {
    const id = content.itemId;
    dialog.close();
    window.RTVC_MOBILE?.openTitle(id);
  };
  restart.onclick = () => {
    if (!media) return;
    cancelNext();
    restarted = true;
    media.currentTime = 0;
    report();
    media.play().catch(() => {});
    sendPartySync("seek", { playing: true, positionMs: 0 });
  };
  next.onclick = () => changeEpisode(index + 1);
  partyBtn.onclick = () => togglePartyPanel();
  episodeMenu.onclick = () => episodes.hidden ? openEpisodes() : closeEpisodes();
  find("[data-episode-close]").onclick = () => closeEpisodes();
  pauseEpisodes.onclick = async () => {
    if (document.fullscreenElement === stage) await document.exitFullscreen();
    if (episodes.hidden) openEpisodes();
    else closeEpisodes();
  };
  seasonSelect.onchange = renderEpisodes;
  comments.onclick = () => panel.hidden
    ? showComments({ id: content.itemId, title: content.title }) : closeComments();
  function finishTrailer() {
    const previous = trailerReturn;
    trailerReturn = null;
    content = previous.content;
    index = previous.index;
    goBack.focus();
    load(previous.position, true);
  }
  trailer.onclick = () => {
    if (!media || !content.trailerAssetId) return;
    report();
    trailerReturn = { content, index, position: clock(media.currentTime) };
    content = {
      ...content, itemId: "trailer:" + content.itemId, title: "Tráiler — " + content.title,
      assetId: content.trailerAssetId, videoNodeId: null, streamUrl: "",
      playlist: null, resumePositionMs: 0, rankedPlayback: false, synopsis: ""
    };
    index = 0;
    goBack.focus();
    load();
  };

  async function startWatchParty(payload, name) {
    const obj = typeof payload === "string" ? JSON.parse(payload) : { ...payload };
    obj.watchParty = { mode: "create", name: name || partyApi?.getSavedName() || "Invitado" };
    playMedia(obj);
  }

  async function joinWatchParty(rawCode, name) {
    if (!partyApi) {
      window.RTVC_MOBILE?.onVoiceStatus("Watch Party no está disponible.");
      return;
    }
    const cleanCode = partyApi.normalizeCode(rawCode);
    if (!cleanCode || cleanCode.length < 4) {
      throw new Error("Ingresa un código de sala válido.");
    }
    const info = await partyApi.inspectRoom(cleanCode);
    const rem = info?.state?.media;
    const targetPos = partyApi.computeTargetPositionMs(info?.state);
    const basePayload = rem ? {
      itemId: rem.itemId || "party",
      title: rem.title || "Open RTV Colombia",
      subtitle: rem.subtitle || "",
      artworkUrl: rem.artworkUrl || "",
      mediaType: rem.mediaType || "video",
      isLive: Boolean(rem.isLive),
      streamUrl: rem.streamUrl || "",
      assetId: rem.assetId || "",
      videoNodeId: rem.videoNodeId || "",
      baseUrlHls: rem.baseUrlHls || api.getBaseUrlHls(),
      cmsBaseUrl: rem.cmsBaseUrl || "",
      episodeId: rem.episodeId || "",
      resumePositionMs: targetPos,
      startPaused: !info?.state?.playing,
      watchParty: { mode: "join", code: cleanCode, name: name || partyApi.getSavedName() }
    } : {
      itemId: "party-lobby",
      title: `Sala ${cleanCode}`,
      subtitle: "Esperando título del anfitrión…",
      mediaType: "video",
      isLive: false,
      streamUrl: "",
      assetId: "",
      resumePositionMs: 0,
      startPaused: true,
      watchParty: { mode: "join", code: cleanCode, name: name || partyApi.getSavedName() }
    };
    playMedia(basePayload);
  }

  window.RTVC_WEB = {
    ...community,
    playMedia,
    openTitleComments,
    startWatchParty,
    joinWatchParty,
    getPartyDebugInfo: () => ({
      snapshot: partySession?.getSnapshot() || null,
      peers: partySession?.getPeerDebugInfo() || []
    }),
    async shareTitle(title, text, id) {
      const url = new URL(basePath, location.href);
      if (/^[1-9][0-9]{0,8}$/.test(id)) {
        if (basePath === "/") url.pathname = "/titulo/" + id;
        else url.searchParams.set("titulo", id);
      }
      try {
        if (navigator.share) await navigator.share({ title, text, url: url.href });
        else {
          await navigator.clipboard.writeText(url.href);
          window.RTVC_MOBILE?.onVoiceStatus("Enlace copiado");
        }
      } catch (error) {
        if (error.name !== "AbortError") window.RTVC_MOBILE?.onVoiceStatus("No se pudo compartir el enlace.");
      }
    }
  };
  window.addEventListener("DOMContentLoaded", () => {
    const id = location.pathname.match(/^\/titulo\/([1-9][0-9]{0,8})$/)?.[1] || new URLSearchParams(location.search).get("titulo");
    if (id && !window.RTVC_WEB_CONFIG.offline) window.RTVC_MOBILE?.openTitle(id);
    const roomCode = location.pathname.match(/^\/sala\/([A-Za-z0-9]{4,10})\/?$/i)?.[1] || new URLSearchParams(location.search).get("sala");
    if (roomCode) {
      setTimeout(() => {
        joinWatchParty(roomCode).catch((err) => {
          window.RTVC_MOBILE?.onVoiceStatus(err?.message || "Sala no encontrada o expirada.");
        });
      }, 250);
    }
  });
})();
