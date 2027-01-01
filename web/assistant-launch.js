(() => {
  const listings = window.RTVC_WEB_CONFIG?.assistantListings;
  if (!listings?.length) return;

  window.RTVC_ASSISTANT = {
    render(escape) {
      return `<details class="web-assistant-picker">
        <summary class="web-footer-action">
          Conectar con…
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m7 14 5-5 5 5"/></svg>
        </summary>
        <div class="web-assistant-panel">
          <div class="web-assistant-links">
            ${listings.map(({ name, url }) => url
              ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(name)}</a>`
              : `<span aria-disabled="true">${escape(name)}<small>Por publicar</small></span>`
            ).join("")}
          </div>
        </div>
      </details>`;
    }
  };

  document.addEventListener("click", event => {
    const picker = document.querySelector(".web-assistant-picker[open]");
    if (picker && !picker.contains(event.target)) picker.open = false;
  });

  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const picker = event.target.closest(".web-assistant-picker[open]");
    if (!picker) return;
    picker.open = false;
    picker.querySelector("summary").focus();
  });
})();
