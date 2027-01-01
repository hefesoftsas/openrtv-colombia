(() => {
  const catalog = window.RTVC_WEB_CONFIG?.assistantCatalog;
  if (!catalog) return;

  const prompt = `Consulta el catálogo público de Open RTV Colombia en ${catalog}. Recomiéndame cinco títulos colombianos de géneros variados. Incluye enlaces a las fichas que puedas verificar.`;
  const destinations = [
    ["Claude", new URL("https://claude.ai/new")],
    ["ChatGPT", new URL("https://chatgpt.com/")],
    ["Gemini", new URL("https://gemini.google.com/app")]
  ];
  for (const [name, url] of destinations) {
    if (name !== "Gemini") url.searchParams.set("q", prompt);
  }

  window.RTVC_ASSISTANT = {
    render(escape) {
      return `<details class="web-assistant-picker">
        <summary class="web-footer-action">
          Conectar con…
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m7 14 5-5 5 5"/></svg>
        </summary>
        <div class="web-assistant-panel">
          <div class="web-assistant-links">
            ${destinations.map(([name, url]) =>
              `<a href="${escape(url.href)}" target="_blank" rel="noopener noreferrer" ${name === "Gemini" ? "data-open-gemini" : ""}>${name}${name === "Gemini" ? "<small>Copiar y abrir</small>" : ""}</a>`
            ).join("")}
          </div>
          <div class="web-assistant-manual" data-gemini-manual hidden>
            <label>Consulta para Gemini<textarea readonly rows="3">${escape(prompt)}</textarea></label>
            <a href="https://gemini.google.com/app" target="_blank" rel="noopener noreferrer">Abrir Gemini</a>
          </div>
        </div>
      </details>`;
    }
  };

  document.addEventListener("click", async event => {
    const picker = document.querySelector(".web-assistant-picker[open]");
    if (!picker) return;
    if (!picker.contains(event.target)) {
      picker.open = false;
      return;
    }
    const link = event.target.closest("[data-open-gemini]");
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    try {
      await navigator.clipboard.writeText(prompt);
      location.assign(link.href);
    } catch {
      const manual = picker.querySelector("[data-gemini-manual]");
      manual.hidden = false;
      const text = manual.querySelector("textarea");
      text.focus();
      text.select();
    }
  });

  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const picker = event.target.closest(".web-assistant-picker[open]");
    if (!picker) return;
    picker.open = false;
    picker.querySelector("summary").focus();
  });
})();
