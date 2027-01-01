(() => {
  const publicKey = window.RTVC_WEB_CONFIG?.pushPublicKey;
  if (!isSecureContext || !publicKey) return;
  const ready = "serviceWorker" in navigator ? navigator.serviceWorker.ready : null;
  const supported = Boolean(ready && "PushManager" in window && "Notification" in window);
  const buttons = [...document.querySelectorAll("[data-news-notifications]")];
  const panel = document.createElement("section");
  panel.id = "web-news-panel";
  panel.className = "web-news-panel";
  panel.hidden = true;
  panel.tabIndex = -1;
  panel.setAttribute("aria-labelledby", "web-news-heading");
  panel.innerHTML = `
    <div class="web-news-setting">
      <div>
        <h2 id="web-news-heading">Notificaciones</h2>
        <p>Estrenos y episodios nuevos</p>
      </div>
      <button type="button" class="web-news-switch" role="switch" aria-label="Avisos de nuevos títulos y episodios"
        aria-checked="false" aria-describedby="web-news-status" data-news-change disabled></button>
    </div>
    <p id="web-news-status" class="web-news-status" role="status"></p>`;
  document.body.append(panel);
  const status = panel.querySelector("[role=status]");
  const change = panel.querySelector("[data-news-change]");
  let registration;
  let subscription;
  let opener;
  let enabled = false;
  let busy = false;
  let errorMessage = "";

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
    const denied = supported && Notification.permission === "denied";
    change.hidden = !supported || denied;
    change.disabled = busy || !registration;
    change.setAttribute("aria-checked", String(enabled && !denied));
    const platform = navigator.platform;
    // iPad in desktop mode reports MacIntel.
    const appleMobile = /iPhone|iPad|iPod/.test(platform) || platform === "MacIntel" && navigator.maxTouchPoints > 1;
    const text = !supported
      ? appleMobile ? "Abre la app desde la pantalla de inicio para recibir avisos." : "Este navegador no admite avisos."
      : denied ? "Los avisos están bloqueados en los ajustes del navegador."
      : errorMessage || (busy ? "Guardando…" : !registration ? "Preparando los avisos…" : "");
    status.textContent = text;
    status.hidden = !text;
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
      (change.disabled || change.hidden ? panel : change).focus({ preventScroll: true });
    };
  }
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
  if (!supported) return;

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
