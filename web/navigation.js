(() => {
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const controls = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, video[controls], audio[controls]';
  const detail = document.getElementById("detail-modal");
  let origin;

  function focusable(scope) {
    return Array.from(scope.querySelectorAll(controls)).filter((node) =>
      node.tabIndex >= 0 && node.getClientRects().length && !node.closest('[hidden], [inert], [aria-disabled="true"]')
    );
  }

  if (detail) {
    new MutationObserver(() => {
      if (!detail.hidden) {
        if (!detail.contains(document.activeElement)) {
          origin = document.activeElement;
          document.getElementById("detail-close")?.focus();
        }
      } else if (origin?.isConnected && !document.querySelector("dialog[open]")) {
        origin.focus();
        origin = null;
      }
    }).observe(detail, { attributes: true, attributeFilter: ["hidden"] });
  }

  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const current = document.activeElement;
    const player = document.querySelector("dialog.web-watch[open]");
    const sheet = player?.classList.contains("discussion-sheet") ? player.querySelector("#web-discussion") : null;
    const modal = !player && detail && !detail.hidden ? detail : null;
    const scope = (player && document.fullscreenElement) || sheet || player || modal || document;
    if (event.key === "Tab" && (modal || sheet)) {
      const items = focusable(scope);
      const edge = event.shiftKey ? items[0] : items.at(-1);
      if (items.length && (!scope.contains(current) || current === edge)) {
        event.preventDefault();
        (event.shiftKey ? items.at(-1) : items[0]).focus();
      }
      return;
    }

    const direction = arrows[event.key];
    if (!direction) return;
    if (current === document.body) {
      const first = focusable(scope)[0];
      if (first) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    if (current.matches("input, textarea, select, video, audio, [contenteditable]") ||
        !current.matches(controls)) return;

    const [dx, dy] = direction;
    const row = dx && current.closest(".row-track");
    const from = current.getBoundingClientRect();
    const centerX = from.left + from.width / 2;
    const centerY = from.top + from.height / 2;
    let target;
    let best = Infinity;
    for (const candidate of focusable(row || scope)) {
      if (candidate === current) continue;
      const to = candidate.getBoundingClientRect();
      const x = to.left + to.width / 2 - centerX;
      const y = to.top + to.height / 2 - centerY;
      const forward = x * dx + y * dy;
      if (forward <= 2) continue;
      const sideways = Math.abs(y * dx + x * dy);
      const score = forward + sideways * 2.5;
      if (score < best) {
        best = score;
        target = candidate;
      }
    }
    if (target) {
      event.preventDefault();
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  });
})();
