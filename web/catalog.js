(() => {
  if (!("IntersectionObserver" in window)) return;

  const pictures = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const image = entry.target;
      pictures.unobserve(image);
      if (!image.isConnected || !image.dataset.catalogArt) continue;
      image.src = image.dataset.catalogArt;
      delete image.dataset.catalogArt;
    }
  }, { rootMargin: "240px 180px" });

  function forImages(node, visit) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.matches("img[data-catalog-art]")) visit(node);
    node.querySelectorAll("img[data-catalog-art]").forEach(visit);
  }
  const observe = (image) => pictures.observe(image);
  const discard = (image) => pictures.unobserve(image);
  const tree = new MutationObserver((changes) => {
    for (const change of changes) {
      change.removedNodes.forEach((node) => forImages(node, discard));
      change.addedNodes.forEach((node) => forImages(node, observe));
    }
  });
  for (const id of ["app-content", "detail-content"]) {
    const container = document.getElementById(id);
    if (container) {
      forImages(container, observe);
      tree.observe(container, { childList: true, subtree: true });
    }
  }
})();
