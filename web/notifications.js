(() => {
  const publicKey = window.RTVC_WEB_CONFIG?.pushPublicKey;
  const offlineDownloads = Boolean(window.RTVC_WEB_CONFIG?.offlineDownloads);
  if (!isSecureContext || (!publicKey && !offlineDownloads)) return;
  const ready = "serviceWorker" in navigator ? navigator.serviceWorker.ready : null;
  const supported = Boolean(ready && "PushManager" in window && "Notification" in window);
  const notifSupported = Boolean("Notification" in window);
  const buttons = [...document.querySelectorAll("[data-news-notifications]")];
  const panel = document.createElement("section");
  panel.id = "web-news-panel";
  panel.className = "web-news-panel";
  panel.hidden = true;
  panel.tabIndex = -1;
  panel.setAttribute("aria-labelledby", "web-news-heading");
  const newsSection = publicKey ? `
    <div class="web-news-setting">
      <div>
        <h2 id="web-news-heading">Notificaciones</h2>
        <p>Estrenos y episodios nuevos</p>
      </div>
      <button type="button" class="web-news-switch" role="switch" aria-label="Avisos de nuevos títulos y episodios"
        aria-checked="false" aria-describedby="web-news-status" data-news-change disabled></button>
    </div>
    <p id="web-news-status" class="web-news-status" role="status"></p>` : `
    <div class="web-news-setting">
      <div>
        <h2 id="web-news-heading">Avisos y descargas</h2>
        <p>Progreso de descargas sin conexión</p>
      </div>
      <button type="button" class="web-news-switch" role="switch" aria-label="Permitir avisos de descargas"
        aria-checked="false" aria-describedby="web-news-status" data-dl-notif-toggle hidden></button>
    </div>
    <p id="web-news-status" class="web-news-status" role="status"></p>`;
  const downloadsSection = offlineDownloads ? `
    <div id="web-news-downloads" class="web-news-downloads" hidden></div>` : "";
  panel.innerHTML = newsSection + downloadsSection;
  document.body.append(panel);
  const status = panel.querySelector("[role=status]");
  const change = panel.querySelector("[data-news-change]");
  const dlNotifToggle = panel.querySelector("[data-dl-notif-toggle]");
  const dlBox = panel.querySelector("#web-news-downloads");
  let registration;
  let subscription;
  let opener;
  let enabled = false;
  let busy = false;
  let errorMessage = "";
  let lastSnapshot = null;

  function place() {
    if (!opener) return;
    const { top, right, bottom } = opener.getBoundingClientRect();
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const rail = opener.classList.contains("rail-btn");
    const alongside = rail && right + width + 24 <= document.documentElement.clientWidth;
    const left = alongside ? right + 8 : Math.max(12, right - width);
    const preferredTop = alongside ? top : bottom + 8;
    panel.style.left = left + "px";
    panel.style.top = Math.max(12, Math.min(preferredTop, window.innerHeight - height - 12)) + "px";
  }

  function formatSize(bytes) {
    const b = Math.max(0, Number(bytes) || 0);
    if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
    if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function escapeText(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function paintDownloads() {
    if (!dlBox) return;
    const items = Array.isArray(lastSnapshot?.items) ? lastSnapshot.items : [];
    const activeItems = items.filter((it) => it && (it.state === "downloading" || it.state === "queued" || it.state === "preparing"));
    const hasActivity = activeItems.length > 0;
    buttons.forEach((b) => b.classList.toggle("has-downloads-activity", hasActivity));
    if (!hasActivity) {
      dlBox.hidden = true;
      dlBox.innerHTML = "";
      place();
      return;
    }
    const current = activeItems.find((it) => it.state === "downloading") || activeItems[0];
    const pct = Math.max(0, Math.min(100, Number(current.percent) || 0));
    const title = current.episodeTitle || current.title || "Descarga";
    const meta = [
      `${pct}%`,
      current.bytesDownloaded ? formatSize(current.bytesDownloaded) : "",
      activeItems.length > 1 ? `1 de ${activeItems.length}` : ""
    ].filter(Boolean).join(" · ");
    dlBox.hidden = false;
    dlBox.innerHTML = `
      <div class="web-news-dl-head">
        <span class="web-news-dl-title">${escapeText(title)}</span>
        <span class="web-news-dl-meta">${escapeText(meta)}</span>
      </div>
      <div class="web-news-dl-bar"><div class="web-news-dl-fill" style="width:${pct}%"></div></div>
      <div class="web-news-dl-actions">
        <button type="button" class="web-news-dl-btn" data-news-dl-pause="${escapeText(current.downloadId)}">Pausar</button>
        <button type="button" class="web-news-dl-btn primary" data-news-dl-open>Ver descargas</button>
      </div>`;
    dlBox.querySelector("[data-news-dl-pause]")?.addEventListener("click", (e) => {
      const id = e.currentTarget.dataset.newsDlPause;
      window.RTVC_OFFLINE?.pauseDownload?.(id);
    });
    dlBox.querySelector("[data-news-dl-open]")?.addEventListener("click", () => {
      close(false);
      window.RTVC_MOBILE?.openTab?.("descargas");
    });
    place();
  }

  function paint() {
    const permission = "Notification" in window ? Notification.permission : null;
    const active = permission === "granted" && (publicKey ? enabled : true);
    const label = active ? "Notificaciones activadas"
      : permission === "denied" ? "Notificaciones bloqueadas" : "Notificaciones desactivadas";
    for (const button of buttons) {
      button.querySelector("[data-news-bell-on]").toggleAttribute("hidden", !active);
      button.querySelector("[data-news-bell-off]").toggleAttribute("hidden", active);
      button.setAttribute("aria-label", label);
      button.title = label;
    }
    if (change) {
      const denied = supported && Notification.permission === "denied";
      change.hidden = !supported || denied;
      change.disabled = busy || !registration;
      change.setAttribute("aria-checked", String(enabled && !denied));
      const platform = navigator.platform;
      const appleMobile = /iPhone|iPad|iPod/.test(platform) || platform === "MacIntel" && navigator.maxTouchPoints > 1;
      const text = !supported
        ? appleMobile ? "Abre la app desde la pantalla de inicio para recibir avisos." : "Este navegador no admite avisos."
        : denied ? "Los avisos están bloqueados en los ajustes del navegador."
        : errorMessage || (busy ? "Guardando…" : !registration ? "Preparando los avisos…" : "");
      status.textContent = text;
      status.hidden = !text;
    } else if (dlNotifToggle) {
      const perm = notifSupported ? Notification.permission : "unsupported";
      dlNotifToggle.hidden = !notifSupported || perm === "denied";
      dlNotifToggle.disabled = busy || perm === "granted";
      dlNotifToggle.setAttribute("aria-checked", String(perm === "granted"));
      const text = perm === "unsupported"
        ? "Las descargas mostrarán progreso dentro de la app."
        : perm === "denied"
          ? "Avisos del navegador bloqueados. El progreso se muestra dentro de la app."
          : perm === "granted"
            ? "Avisos del navegador activos para descargas."
            : errorMessage || "Activa los avisos para ver el progreso en segundo plano.";
      status.textContent = text;
      status.hidden = !text;
    }
    paintDownloads();
    place();
  }

  function close(restoreFocus = false) {
    if (!opener) return;
    const trigger = opener;
    opener = undefined;
    trigger.setAttribute("aria-expanded", "false");
    panel.hidden = true;
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  async function save(method, current) {
    const response = await fetch("/api/notifications/subscription", {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(current),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error("No se pudo guardar el ajuste");
  }

  for (const button of buttons) {
    button.hidden = false;
    button.setAttribute("aria-controls", panel.id);
    button.setAttribute("aria-expanded", "false");
    button.onclick = () => {
      if (opener === button) return close(true);
      close();
      opener = button;
      button.setAttribute("aria-expanded", "true");
      panel.hidden = false;
      paint();
      const target = change && !change.disabled && !change.hidden
        ? change
        : dlNotifToggle && !dlNotifToggle.disabled && !dlNotifToggle.hidden
          ? dlNotifToggle
          : panel;
      target.focus({ preventScroll: true });
    };
  }
  window.addEventListener("openrtv:downloads-snapshot", (event) => {
    lastSnapshot = event.detail || null;
    paintDownloads();
  });
  document.addEventListener("click", event => {
    if (opener && !panel.contains(event.target) && !opener.contains(event.target)) close();
  });
  document.addEventListener("focusin", event => {
    if (opener && !panel.contains(event.target) && !opener.contains(event.target)) close();
  });
  document.addEventListener("keydown", event => {
    if (!opener || event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    close(true);
  });
  window.addEventListener("resize", () => {
    if (opener && !opener.getClientRects().length) close();
    else place();
  });
  window.addEventListener("scroll", place, { passive: true });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) paint(); });
  navigator.permissions?.query?.({ name: "notifications" })
    .then(permission => permission.addEventListener("change", paint))
    .catch(() => {});
  paint();

  if (dlNotifToggle) {
    dlNotifToggle.onclick = async () => {
      if (busy || !notifSupported) return;
      busy = true;
      errorMessage = "";
      paint();
      try {
        const res = window.RTVC_OFFLINE?.requestNotificationPermission
          ? await window.RTVC_OFFLINE.requestNotificationPermission()
          : await Notification.requestPermission();
        if (res === "denied") errorMessage = "Avisos bloqueados en el navegador.";
      } catch {
        errorMessage = "No se pudo solicitar el permiso.";
      } finally {
        busy = false;
        paint();
      }
    };
  }

  if (!publicKey || !supported) return;

  ready.then(async (worker) => {
    registration = worker;
    busy = true;
    paint();
    try {
      subscription = await registration.pushManager.getSubscription();
      if (subscription && Notification.permission === "granted") {
        await save("PUT", subscription);
        enabled = true;
      }
    } catch {
      errorMessage = "No se pudo sincronizar. Vuelve a intentarlo.";
    } finally {
      busy = false;
      paint();
    }
  });

  change.onclick = async () => {
    if (!registration || busy) return;
    busy = true;
    errorMessage = "";
    paint();
    try {
      if (enabled) {
        const current = subscription;
        await current.unsubscribe();
        subscription = undefined;
        enabled = false;
        await save("DELETE", current);
      } else {
        subscription ||= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
        await save("PUT", subscription);
        enabled = true;
      }
    } catch {
      errorMessage = "No se pudo guardar el ajuste. Vuelve a intentarlo.";
    } finally {
      busy = false;
      paint();
      if (opener && !change.hidden && !panel.contains(document.activeElement)) {
        change.focus({ preventScroll: true });
      }
    }
  };
})();
