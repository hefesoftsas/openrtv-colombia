(() => {
  const { supabaseUrl, publicKey, altcha, backendOrigin = "" } = window.RTVC_WEB_CONFIG;
  let widgetModule;
  const loadWidget = () => widgetModule ||= import(altcha).catch((error) => {
    widgetModule = null;
    throw error;
  });
  const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const seedKey = "rtvc_web_viewer_v1";
  let seed;
  try {
    seed = localStorage.getItem(seedKey);
    if (!seed) {
      seed = hex(crypto.getRandomValues(new Uint8Array(32)));
      localStorage.setItem(seedKey, seed);
    }
  } catch {
    seed = null;
  }
  const available = Boolean(publicKey && seed && crypto.subtle);
  const validTitle = (id) => /^[1-9][0-9]{0,8}$/.test(String(id));
  const configuredCatalog = () => {
    const provider = window.RTVC_WEB_CONFIG.provider;
    return !provider || window.RTVC_API?.getActiveProvider()?.id === provider.id;
  };
  const canDiscuss = (id) => available && validTitle(id) && configuredCatalog();
  const marker = async (scope) => available
    ? hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(seed + ":" + scope))))
    : "";
  const rpc = async (name, params) => {
    const response = await fetch(supabaseUrl + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: { apikey: publicKey, "Content-Type": "application/json" },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(9000)
    });
    if (!response.ok) throw new Error("Servicio temporalmente no disponible");
    return response.status === 204 ? null : response.json();
  };

  const element = (tag, className, value) => {
    const node = document.createElement(tag);
    node.className = className;
    if (value != null) node.textContent = value;
    return node;
  };
  const button = (label, action, className = "web-quiet") => {
    const node = element("button", className, label);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  };
  const date = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", year: "numeric" });

  function discussion(panel, title, close, { showTitle = true } = {}) {
    const id = String(title.id);
    const heading = element("h2", "", "Comentarios");
    heading.tabIndex = -1;
    const back = button("← Todos los comentarios", () => show(null), "web-text-button web-thread-back");
    const context = element("p", "web-thread-title", title.title);
    const status = element("div", "web-comment-status");
    status.setAttribute("role", "status");
    const list = element("div", "web-comment-list");
    const parent = element("div", "web-comment-parent");
    const more = button("Ver más comentarios", () => load(next), "web-action");
    const form = element("form", "web-comment-form");
    const compose = button("Añadir un comentario", () => {
      form.hidden = false;
      compose.hidden = true;
      updateComposer();
      input.focus();
    }, "web-compose-trigger");
    const label = element("label", "web-visually-hidden", "Escribe un comentario");
    const input = element("textarea", "");
    input.id = "web-comment-draft";
    input.required = true;
    input.maxLength = 500;
    input.rows = 2;
    label.htmlFor = input.id;
    const captcha = document.createElement("altcha-widget");
    captcha.setAttribute("challengeurl", backendOrigin + "/api/comment-challenge");
    captcha.setAttribute("workers", "2");
    captcha.setAttribute("refetchonexpire", "false");
    captcha.setAttribute("strings", JSON.stringify({
      label: "No soy un robot", verifying: "Verificando…", verified: "Verificación completada",
      error: "No se pudo verificar. Intenta de nuevo.", expired: "Verificación vencida. Intenta de nuevo.",
      ariaLinkLabel: "Más información sobre ALTCHA"
    }));
    let proof;
    let posting = false;
    const submit = element("button", "web-primary", "Publicar");
    submit.type = "submit";
    const formStatus = element("p", "web-comment-status");
    formStatus.setAttribute("role", "status");
    const formActions = element("div", "web-compose-actions");
    const cancel = button("Cancelar", () => closeComposer(true), "web-text-button");
    formActions.append(cancel, submit);
    form.append(label, input, captcha, formActions, formStatus);
    let requestedVerification = false;
    const loadVerification = () => {
      requestedVerification = true;
      loadWidget().then(() => {
        if (formStatus.querySelector("[data-retry-verification]")) formStatus.replaceChildren();
      }).catch(() => {
        requestedVerification = false;
        if (form.hidden || captcha.hidden) return;
        const retry = button("Reintentar", loadVerification, "web-text-button");
        retry.dataset.retryVerification = "";
        formStatus.replaceChildren("No se pudo cargar la verificación. ", retry);
      });
    };
    function updateComposer() {
      captcha.hidden = !input.value.trim();
      submit.disabled = posting || !proof || captcha.hidden;
      if (!form.hidden && !captcha.hidden && !requestedVerification) loadVerification();
    }
    captcha.addEventListener("statechange", ({ detail }) => {
      proof = undefined;
      if (detail?.state === "verified" && typeof detail.payload === "string") {
        try { proof = JSON.parse(atob(detail.payload)); } catch {}
      }
      updateComposer();
    });
    const resetCaptcha = () => {
      proof = undefined;
      captcha.reset?.();
      updateComposer();
    };
    const header = element("header", "web-panel-header");
    const scroll = element("div", "web-discussion-scroll");
    const editor = element("div", "web-discussion-editor");
    editor.append(compose, form);
    context.hidden = !showTitle;
    scroll.append(context, back, parent, editor, status, list, more);
    panel.replaceChildren(header, scroll);
    const dismiss = button("×", close, "web-action web-dismiss");
    dismiss.setAttribute("aria-label", "Cerrar comentarios");
    header.append(heading, dismiss);

    const viewer = marker("discussion:" + id);
    const drafts = new Map();
    let thread;
    let next;
    let loading;
    let generation = 0;

    function closeComposer(restoreFocus = false) {
      form.hidden = true;
      compose.hidden = false;
      compose.textContent = input.value.trim() ? "Continuar borrador" : thread ? "Añadir una respuesta" : "Añadir un comentario";
      formStatus.replaceChildren();
      resetCaptcha();
      if (restoreFocus) compose.focus();
    }

    function show(comment) {
      generation++;
      thread = comment;
      next = null;
      loading = false;
      heading.textContent = thread ? "Respuestas" : "Comentarios";
      back.hidden = !thread;
      parent.hidden = !thread;
      parent.replaceChildren();
      if (thread) parent.append(card(thread, false));
      label.textContent = thread ? "Escribe una respuesta" : "Escribe un comentario";
      input.placeholder = thread ? "Escribe una respuesta…" : "Escribe un comentario…";
      input.value = drafts.get(thread?.id)?.body || "";
      closeComposer();
      list.replaceChildren();
      scroll.scrollTop = 0;
      heading.focus();
      load(null);
    }

    function card(comment, replies) {
      const item = element("article", "web-comment");
      const avatar = element("span", "web-comment-avatar", comment.mine ? "T" : "E");
      avatar.setAttribute("aria-hidden", "true");
      const copy = element("div", "web-comment-copy");
      const author = element("div", "web-comment-meta", comment.mine ? "Tú" : "Espectador");
      const created = new Date(comment.createdAt);
      if (Number.isFinite(created.getTime())) author.append(element("time", "", date.format(created)));
      const body = element("p", "", comment.body);
      const actions = element("div", "web-comment-actions");
      const like = button("", () => vote("like"), "web-comment-vote");
      const dislike = button("", () => vote("dislike"), "web-comment-vote");
      const thumb = '<path d="M7 10v10m0-10 5-7c1.5 0 2.5 1.5 2 3l-1 4h5a2 2 0 0 1 2 2.4l-1.3 6A2 2 0 0 1 16.7 20H4V10z"/>';
      like.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + thumb + '</svg><span></span>';
      dislike.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + thumb + '</svg>';
      dislike.dataset.downvote = "";
      dislike.setAttribute("aria-label", "No me gusta");
      function paint() {
        like.querySelector("span").textContent = comment.likes || "";
        like.setAttribute("aria-label", comment.likes ? "Me gusta, " + comment.likes : "Me gusta");
        like.setAttribute("aria-pressed", String(comment.reaction === "like"));
        dislike.setAttribute("aria-pressed", String(comment.reaction === "dislike"));
      }
      async function vote(reaction) {
        like.disabled = dislike.disabled = true;
        try {
          Object.assign(comment, await rpc("rtvc_react_to_comment", {
            p_title: id, p_comment: comment.id, p_viewer: await viewer,
            p_reaction: comment.reaction === reaction ? null : reaction
          }));
          paint();
        } catch {
          status.textContent = "No se pudo guardar la reacción. Inténtalo de nuevo.";
        } finally {
          like.disabled = dislike.disabled = false;
        }
      }
      paint();
      actions.append(like, dislike);
      if (replies) actions.append(button(
        comment.replies ? comment.replies + (comment.replies === 1 ? " respuesta" : " respuestas") : "Responder",
        () => {
          show(comment);
          if (!comment.replies) compose.click();
        },
        "web-text-button"
      ));
      copy.append(author, body, actions);
      item.append(avatar, copy);
      return item;
    }

    async function load(cursor) {
      if (loading) return;
      const request = generation;
      loading = true;
      more.hidden = true;
      status.textContent = "Cargando comentarios…";
      try {
        const page = await rpc("rtvc_discussion", {
          p_title: id, p_thread: thread?.id ?? null, p_before: cursor, p_viewer: await viewer
        });
        if (request !== generation) return;
        if (!cursor) list.replaceChildren();
        list.append(...page.items.map((comment) => card(comment, !thread)));
        status.textContent = list.children.length ? "" : thread ? "Todavía no hay respuestas." : "Sé la primera persona en comentar.";
        next = page.next;
        more.hidden = !next;
      } catch {
        if (request !== generation) return;
        status.textContent = "No se pudieron cargar los comentarios. ";
        status.append(button("Reintentar", () => load(cursor)));
      } finally {
        if (request === generation) loading = false;
      }
    }

    input.addEventListener("input", () => {
      drafts.set(thread?.id, { body: input.value, request: crypto.randomUUID() });
      updateComposer();
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const body = input.value.trim();
      if (!body || !proof || posting) return;
      const parentId = thread?.id;
      const draft = drafts.get(parentId) || { body, request: crypto.randomUUID() };
      drafts.set(parentId, draft);
      const request = generation;
      posting = true;
      const solution = proof;
      resetCaptcha();
      formStatus.textContent = "Publicando…";
      try {
        const result = await rpc("rtvc_post_discussion_verified", {
          p_title: id, p_parent: parentId ?? null, p_viewer: await viewer, p_request: draft.request, p_body: body,
          p_altcha: solution
        });
        if (result.published && drafts.get(parentId) === draft) {
          drafts.delete(parentId);
          if (request === generation) input.value = "";
        }
        if (request !== generation) return;
        if (!result.published) {
          formStatus.textContent = result.reason === "captcha_invalid"
            ? "Completa de nuevo la verificación."
            : "Espera un momento antes de publicar otro comentario.";
          return;
        }
        if (!input.value) closeComposer(true);
        else formStatus.textContent = "Publicado.";
        generation++;
        loading = false;
        await load(null);
      } catch {
        if (request === generation) formStatus.textContent = "No se pudo publicar. Puedes volver a intentarlo.";
      } finally {
        posting = false;
        updateComposer();
      }
    });
    show(null);
  }

  window.RTVC_COMMUNITY = {
    discussion,
    canDiscuss,
    getRankingsUrl: () => configuredCatalog() ? supabaseUrl : "",
    getSupabasePublishableKey: () => publicKey,
    getReactionMarker: (id) => canDiscuss(id) ? marker("reaction:" + id) : "",
    async recordView(id) {
      if (!canDiscuss(id)) return;
      const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Bogota",
        year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      await rpc("rtvc_record_view", { p_title: id, p_day: day, p_viewer: await marker("view:" + day + ":" + id) });
    }
  };
})();
