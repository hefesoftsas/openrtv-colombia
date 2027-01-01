(() => {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const supportsVoice = Boolean(window.isSecureContext && Recognition);
  document.documentElement.classList.toggle("web-voice", supportsVoice);
  let listening;

  function searchByVoice() {
    if (!supportsVoice) return;
    if (listening) {
      listening.abort();
      return;
    }

    const recognition = new Recognition();
    const app = window.RTVC_MOBILE;
    recognition.lang = "es-CO";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    const markListening = (value) => document.querySelectorAll('[data-action="voice-search"]').forEach(
      (button) => button.setAttribute("aria-pressed", String(value))
    );
    listening = recognition;
    recognition.onstart = () => {
      markListening(true);
      app?.onVoiceStatus("Escuchando…");
    };
    recognition.onresult = (event) => {
      const transcript = event.results[event.resultIndex]?.[0]?.transcript?.trim();
      if (transcript) app?.setSearchQuery(transcript);
    };
    recognition.onerror = ({ error }) => {
      if (error === "aborted") return;
      app?.onVoiceStatus(error === "not-allowed" ? "Permite el acceso al micrófono para buscar por voz."
        : "No pudimos reconocer tu voz. Puedes escribir la búsqueda.");
      app?.focusSearchInput();
    };
    recognition.onend = () => {
      listening = null;
      markListening(false);
    };
    try {
      recognition.start();
    } catch {
      listening = null;
      app?.focusSearchInput();
    }
  }

  function mediaControls(target, metadata, callbacks) {
    const { floating, remote, status, skip, next } = callbacks;
    const video = target instanceof HTMLVideoElement;
    const pip = video && document.pictureInPictureEnabled && typeof target.requestPictureInPicture === "function";
    const webkitPip = video && typeof target.webkitSetPresentationMode === "function"
      && target.webkitSupportsPresentationMode?.("picture-in-picture");
    const applePicker = typeof target.webkitShowPlaybackTargetPicker === "function";
    const remoteApi = target.remote;
    const signal = new AbortController();
    const listen = (node, event, handler) => node.addEventListener(event, handler, { signal: signal.signal });
    let availableWatch;
    let released = false;

    floating.hidden = !(pip || webkitPip);
    const updatePip = () => {
      const active = document.pictureInPictureElement === target || target.webkitPresentationMode === "picture-in-picture";
      floating.setAttribute("aria-pressed", String(active));
    };
    updatePip();
    listen(target, "enterpictureinpicture", updatePip);
    listen(target, "leavepictureinpicture", updatePip);
    listen(target, "webkitpresentationmodechanged", updatePip);
    floating.onclick = async () => {
      try {
        if (document.pictureInPictureElement === target) await document.exitPictureInPicture();
        else if (pip) await target.requestPictureInPicture();
        else if (webkitPip) target.webkitSetPresentationMode(
          target.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture"
        );
      } catch {
        status("La ventana flotante aún no está disponible para este video.");
      }
    };

    const setAvailable = (available) => {
      if (!released) remote.hidden = !available;
    };
    remote.hidden = true;
    if (applePicker) {
      listen(target, "webkitplaybacktargetavailabilitychanged", (event) => setAvailable(event.availability === "available"));
    } else if (remoteApi?.watchAvailability) {
      remoteApi.watchAvailability(setAvailable).then((id) => {
        if (released) remoteApi.cancelWatchAvailability(id).catch(() => {});
        else availableWatch = id;
      }).catch(() => {});
    }
    remote.onclick = async () => {
      try {
        if (applePicker) target.webkitShowPlaybackTargetPicker();
        else await remoteApi.prompt();
      } catch (error) {
        if (error.name !== "NotAllowedError") status("No se pudo conectar al televisor.");
      }
    };

    let lastTap;
    if (video && !metadata.isLive) {
      listen(target, "pointerup", (event) => {
        if (event.pointerType !== "touch" || !event.isPrimary) return;
        const bounds = target.getBoundingClientRect();
        const x = (event.clientX - bounds.left) / bounds.width;
        const y = (event.clientY - bounds.top) / bounds.height;
        const side = y < .72 && x <= .28 ? -1 : y < .72 && x >= .72 ? 1 : 0;
        const time = performance.now();
        if (side && side === lastTap?.side && time - lastTap.time < 340) {
          skip(side * 10);
          lastTap = null;
        } else {
          lastTap = { side, time };
        }
      });
    }

    const session = navigator.mediaSession;
    const actions = {
      play: () => target.play().catch(() => {}),
      pause: () => target.pause(),
      seekbackward: ({ seekOffset }) => skip(-(seekOffset || 10)),
      seekforward: ({ seekOffset }) => skip(seekOffset || 10),
      nexttrack: next
    };
    const bind = (action, handler) => {
      try { session?.setActionHandler(action, handler); } catch {}
    };
    if (session && window.MediaMetadata) {
      session.metadata = new MediaMetadata({
        title: metadata.title, artist: metadata.subtitle, artwork: metadata.artwork ? [{ src: metadata.artwork }] : []
      });
      for (const [action, handler] of Object.entries(actions)) {
        const seeking = action === "seekbackward" || action === "seekforward";
        bind(action, metadata.isLive && seeking ? null : handler || null);
      }
    }
    return () => {
      released = true;
      signal.abort();
      if (availableWatch != null) remoteApi.cancelWatchAvailability(availableWatch).catch(() => {});
      if (session) session.metadata = null;
      for (const action of Object.keys(actions)) bind(action, null);
      if (document.pictureInPictureElement === target) document.exitPictureInPicture().catch(() => {});
      floating.hidden = remote.hidden = true;
      floating.onclick = remote.onclick = null;
    };
  }

  if (supportsVoice) {
    document.addEventListener("click", (event) => {
      if (!event.target.closest('[data-action="voice-search"]')) return;
      event.stopPropagation();
      searchByVoice();
    }, true);
  }
  window.RTVC_DEVICE = { mediaControls };
})();
