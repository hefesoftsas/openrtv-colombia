(() => {
  if (!isSecureContext) return;
  const buttons = window.RTVC_WEB_CONFIG?.desktop ? [] : document.querySelectorAll("[data-install-app]");
  let invitation;

  const setVisible = (value) => buttons.forEach((button) => { button.hidden = !value; });

  window.addEventListener("beforeinstallprompt", (event) => {
    if (!buttons.length) return;
    event.preventDefault();
    invitation = event;
    setVisible(true);
  });
  window.addEventListener("appinstalled", () => {
    invitation = null;
    setVisible(false);
  });
  buttons.forEach((button) => button.addEventListener("click", async () => {
    const prompt = invitation;
    invitation = null;
    setVisible(false);
    if (prompt) {
      try { await prompt.prompt(); } catch {}
    }
  }));

  if ("serviceWorker" in navigator) {
    const basePath = window.RTVC_WEB_CONFIG?.basePath || "/";
    const register = () => navigator.serviceWorker.register(basePath + "service-worker.js").catch(() => {});
    window.addEventListener("load", () => {
      if ("requestIdleCallback" in window) requestIdleCallback(register, { timeout: 2200 });
      else setTimeout(register, 900);
    }, { once: true });
  }
})();
