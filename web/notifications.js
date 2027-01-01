(() => {
  const publicKey = window.RTVC_WEB_CONFIG?.pushPublicKey;
  if (!isSecureContext || !publicKey) return;
  const ready = "serviceWorker" in navigator ? navigator.serviceWorker.ready : null;
  const supported = Boolean(ready && "PushManager" in window && "Notification" in window);
  const buttons = [...document.querySelectorAll("[data-news-notifications]")];
  const dialog = document.createElement("dialog");
  dialog.className = "web-news-dialog";
  dialog.setAttribute("aria-labelledby", "web-news-heading");
  dialog.innerHTML = `
    <h2 id="web-news-heading">Notificaciones</h2>
    <p>Recibe avisos cuando se agreguen títulos o episodios al catálogo de Open RTV Colombia.</p>
    <p class="web-news-status" role="status"></p>
    <div class="web-news-actions">
      <button type="button" class="web-quiet" data-news-close>Cerrar</button>
      <button type="button" class="web-primary" data-news-change disabled>Activar avisos</button>
    </div>`;
  document.body.append(dialog);
  const status = dialog.querySelector("[role=status]");
  const change = dialog.querySelector("[data-news-change]");
  dialog.querySelector("[data-news-close]").onclick = () => dialog.close();
  let registration;
  let subscription;
  let enabled = false;
  let busy = false;

  function paint(message) {
    const denied = supported && Notification.permission === "denied";
    change.hidden = !supported || denied;
    change.disabled = busy || !registration;
    change.textContent = enabled ? "Desactivar avisos" : "Activar avisos";
    status.textContent = message || (!supported
      ? "Este navegador no puede recibir avisos aquí. En iPhone o iPad, añade la app a la pantalla de inicio y ábrela desde allí."
      : denied ? "Los avisos están bloqueados en los ajustes del navegador."
      : !registration ? "Preparando las notificaciones…"
      : enabled ? "Avisos activados en este dispositivo." : "Avisos desactivados en este dispositivo.");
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
    button.onclick = () => {
      paint();
      dialog.showModal();
    };
  }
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
      paint();
    } catch {
      paint("No se pudo sincronizar el ajuste. Puedes volver a intentarlo.");
    } finally {
      busy = false;
      change.disabled = false;
    }
  });

  change.onclick = async () => {
    if (!registration || busy) return;
    busy = true;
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
      paint();
    } catch {
      paint(Notification.permission === "denied" ? "" : "No se pudo guardar el ajuste en el servidor. Intenta nuevamente.");
    } finally {
      busy = false;
      change.disabled = false;
    }
  };
})();
