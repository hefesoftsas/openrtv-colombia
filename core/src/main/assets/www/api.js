/* Open RTV Colombia — Cliente multi-proveedor con complementos estilo Stremio (CMS / JSON / M3U / CC) */
(function () {
  "use strict";

  const web = window.RTVC_WEB_CONFIG;
  const METADATA_PROXY = web ? web.backendOrigin || "" : "https://appassets.androidplatform.net";
  const PROVIDERS_KEY = "andes_providers_v1";
  const CACHE_TTL_MS = 15 * 60 * 1000;
  const STALE_TTL_MS = 24 * 60 * 60 * 1000;
  const HOME_NORM_KEY = "andes_home_norm_v1";
  const CACHE_PREFIX = "andes_api_v1_";
  const MAX_MEM_CACHE = 60;
  const MAX_STORAGE_CACHE = 30;
  const memCache = new Map();

  const DEMO_CC_ITEMS = [
    {
      id: "cc_bbb",
      slug: "",
      title: "Big Buck Bunny",
      synopsis: "Un conejo gigante y pacífico descubre que tres roedores molestan a los animales del bosque y decide darles una divertida lección.",
      brand: "Blender Foundation · CC BY",
      category: "Animación",
      rating: "TP",
      label: "DEMO",
      posterUrl: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/BigBuckBunny.jpg",
      backdropUrl: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/BigBuckBunny.jpg",
      previewVideoUrl: "",
      streamUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
      mediaType: "video",
      duration: "9 min",
      isUnitary: true,
      isKids: true
    },
    {
      id: "cc_sintel",
      slug: "",
      title: "Sintel",
      synopsis: "Una joven emprende un peligroso viaje a través de montañas nevadas para encontrar a Scales, el pequeño dragón que rescató.",
      brand: "Blender Foundation · CC BY",
      category: "Películas",
      rating: "+7",
      label: "DEMO",
      posterUrl: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/Sintel.jpg",
      backdropUrl: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/Sintel.jpg",
      previewVideoUrl: "",
      streamUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4",
      mediaType: "video",
      duration: "14 min",
      isUnitary: true,
      isKids: false
    },
    {
      id: "cc_tos",
      slug: "",
      title: "Tears of Steel",
      synopsis: "En un futuro cercano en Ámsterdam, un grupo de científicos y guerreros intenta corregir un error del pasado que desató una guerra de robots.",
      brand: "Blender Foundation · CC BY",
      category: "Ciencia ficción",
      rating: "+13",
      label: "DEMO",
      posterUrl: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/TearsOfSteel.jpg",
      backdropUrl: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/TearsOfSteel.jpg",
      previewVideoUrl: "",
      streamUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4",
      mediaType: "video",
      duration: "12 min",
      isUnitary: true,
      isKids: false
    },
    {
      id: "cc_ed",
      slug: "",
      title: "Elephants Dream",
      synopsis: "Dos personajes recorren una misteriosa máquina surrealista donde la percepción y la realidad cambian en cada habitación.",
      brand: "Blender Foundation · CC BY",
      category: "Animación",
      rating: "+7",
      label: "DEMO",
      posterUrl: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/ElephantsDream.jpg",
      backdropUrl: "https://storage.googleapis.com/gtv-videos-bucket/sample/images/ElephantsDream.jpg",
      previewVideoUrl: "",
      streamUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4",
      mediaType: "video",
      duration: "10 min",
      isUnitary: true,
      isKids: false
    }
  ];

  function readStoredProviderState() {
    try {
      const nativeRaw =
        window.AndroidMobile?.getProviderStateJson?.() ||
        window.AndroidTV?.getProviderStateJson?.();
      if (nativeRaw) {
        const parsed = JSON.parse(nativeRaw);
        if (parsed && Array.isArray(parsed.providers)) {
          return {
            termsAccepted: Boolean(parsed.termsAccepted),
            activeProviderId: String(parsed.activeProviderId || ""),
            providers: parsed.providers
          };
        }
      }
    } catch (_) {}
    try {
      const localRaw = localStorage.getItem(PROVIDERS_KEY);
      if (localRaw) {
        const parsed = JSON.parse(localRaw);
        if (parsed && Array.isArray(parsed.providers)) {
          return {
            termsAccepted: Boolean(parsed.termsAccepted),
            activeProviderId: String(parsed.activeProviderId || ""),
            providers: parsed.providers
          };
        }
      }
    } catch (_) {}
    return { termsAccepted: false, activeProviderId: "", providers: [] };
  }

  function readProviderState() {
    const state = readStoredProviderState();
    if (web?.provider) {
      const defaultProvider = web.provider;
      state.providers = [defaultProvider, ...state.providers.filter((provider) => provider?.id !== defaultProvider.id)];
      if (!state.providers.some((provider) => provider?.id === state.activeProviderId)) {
        state.activeProviderId = defaultProvider.id;
      }
    }
    return state;
  }

  function saveProviderState(nextState) {
    const clean = {
      termsAccepted: Boolean(nextState && nextState.termsAccepted),
      activeProviderId: String((nextState && nextState.activeProviderId) || ""),
      providers: Array.isArray(nextState && nextState.providers) ? nextState.providers : []
    };
    const serialized = JSON.stringify(web?.provider ? {
      ...clean, providers: clean.providers.filter((provider) => provider?.id !== web.provider.id)
    } : clean);
    try {
      localStorage.setItem(PROVIDERS_KEY, serialized);
    } catch (_) {}
    try {
      window.AndroidMobile?.saveProviderStateJson?.(serialized);
    } catch (_) {}
    try {
      window.AndroidTV?.saveProviderStateJson?.(serialized);
    } catch (_) {}
    const active = clean.providers.find((provider) => provider?.id === clean.activeProviderId) ||
      (web?.provider?.id === clean.activeProviderId ? web?.provider : null);
    cachedBaseHls = (active && active.baseUrlHls && active.baseUrlHls.includes("[node:field_asset_id]"))
      ? safeMediaUrl(active.baseUrlHls)
      : "";
    return clean;
  }

  function getActiveProvider() {
    const st = readProviderState();
    if (!st.providers.length) return null;
    return st.providers.find((p) => p && p.id === st.activeProviderId) || st.providers[0] || null;
  }

  function getActiveCmsBaseUrl() {
    const p = getActiveProvider();
    if (!p || p.type !== "drupal_vod") return "";
    return String(p.baseUrl || "").replace(/\/+$/, "");
  }

  function createDemoProvider() {
    return {
      id: "demo_cc",
      name: "Catálogo Libre (Creative Commons)",
      type: "demo_cc",
      url: "builtin://creative-commons",
      createdAt: Date.now()
    };
  }

  function setActiveProvider(providerId) {
    const st = readProviderState();
    if (!st.providers.some((p) => p && p.id === providerId)) return st;
    st.activeProviderId = String(providerId);
    clearCache();
    return saveProviderState(st);
  }

  function addProvider(provider, opts) {
    const st = readProviderState();
    if (!provider || !provider.id) return st;
    const idx = st.providers.findIndex((p) => p && p.id === provider.id);
    if (idx >= 0) st.providers[idx] = provider;
    else st.providers.push(provider);
    if (!opts || opts.activate !== false) {
      st.activeProviderId = provider.id;
    }
    if (opts && opts.termsAccepted === true) {
      st.termsAccepted = true;
    }
    clearCache();
    return saveProviderState(st);
  }

  function removeProvider(providerId) {
    const st = readProviderState();
    if (providerId === web?.provider?.id) return st;
    st.providers = st.providers.filter((p) => p && p.id !== providerId);
    if (st.activeProviderId === providerId) {
      st.activeProviderId = st.providers[0] ? st.providers[0].id : "";
    }
    clearCache();
    return saveProviderState(st);
  }

  function cacheKeyForProvider(suffix) {
    const p = getActiveProvider();
    return (p ? p.id : "none") + "_" + suffix;
  }

  function normalizeUserUrl(raw) {
    let s = String(raw || "").trim();
    if (!s) return "";
    if (!/^https?:\/\//i.test(s)) s = "https://" + s;
    if (s.startsWith("http://")) s = "https://" + s.slice(7);
    try {
      const u = new URL(s);
      if (u.protocol !== "https:") return "";
      return u.toString().replace(/\/+$/, "");
    } catch (_) {
      return "";
    }
  }

  function parseM3uText(text) {
    const lines = String(text || "").split(/\r?\n/);
    const items = [];
    let pending = null;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      if (line.startsWith("#EXTINF")) {
        const commaIdx = line.lastIndexOf(",");
        const title = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : "Canal";
        const logoM = line.match(/tvg-logo="([^"]+)"/i);
        const groupM = line.match(/group-title="([^"]+)"/i);
        pending = {
          title: stripHtml(title || "Canal"),
          logo: logoM ? safeMediaUrl(logoM[1]) : "",
          group: groupM ? stripHtml(groupM[1]) : "Canales en vivo"
        };
      } else if (!line.startsWith("#")) {
        const streamUrl = safeMediaUrl(line);
        if (!streamUrl) {
          pending = null;
          continue;
        }
        const meta = pending || { title: `Canal ${items.length + 1}`, logo: "", group: "Canales en vivo" };
        const isAudio = /\.(mp3|aac|ogg|m4a)(\?|$)/i.test(streamUrl) || /radio/i.test(meta.group + " " + meta.title);
        items.push({
          id: "m3u_" + items.length,
          slug: "",
          title: meta.title,
          synopsis: meta.group,
          brand: meta.group,
          category: meta.group,
          rating: "",
          label: "EN VIVO",
          posterUrl: meta.logo,
          backdropUrl: meta.logo,
          coverUrl: meta.logo,
          logoUrl: meta.logo,
          streamUrl,
          mediaType: isAudio ? "audio" : "video",
          isLive: true,
          isUnitary: true,
          isKids: /infantil|niñ|kids/i.test(meta.group)
        });
        pending = null;
      }
    }
    return items;
  }

  async function fetchTextWithTimeout(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs || 12000);
    try {
      const res = await fetch(url, {
        method: "GET",
        signal: controller.signal,
        headers: { Accept: "application/json, text/plain, */*" }
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  }

  function makeProviderId(prefix, raw) {
    let h = 0;
    const s = String(raw || "");
    for (let i = 0; i < s.length; i++) {
      h = ((h << 5) - h) + s.charCodeAt(i);
      h |= 0;
    }
    return `${prefix}_${Math.abs(h).toString(36)}`;
  }

  function sanitizeLiveTermIds(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const v of raw) {
      const n = Number(v);
      if (Number.isInteger(n) && n > 0 && n < 100000 && !seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
    }
    return out;
  }

  function sanitizeExtraLive(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (!ch || typeof ch !== "object") continue;
      const streamUrl = safeMediaUrl(ch.streamUrl || ch.hls || ch.url || "");
      const name = stripHtml(ch.name || ch.title || "");
      if (!streamUrl || !name) continue;
      const isAudio = ch.mediaType === "audio" || /radio|emisora/i.test(String(ch.type || "") + " " + name + " " + streamUrl);
      out.push({
        id: String(ch.id || `extra_live_${i}`),
        name,
        type: stripHtml(ch.type || (isAudio ? "RADIO EN VIVO" : "TV EN VIVO")),
        mediaType: isAudio ? "audio" : "video",
        streamUrl,
        tagline: stripHtml(ch.tagline || ch.description || ""),
        currentShow: stripHtml(ch.currentShow || "Transmisión en vivo 24/7"),
        schedule: stripHtml(ch.schedule || "En emisión"),
        coverUrl: safeMediaUrl(ch.coverUrl || ch.cover || ch.image || ""),
        logoUrl: safeMediaUrl(ch.logoUrl || ch.logo || ""),
        palette: Array.isArray(ch.palette) && ch.palette.length >= 2
          ? ch.palette
          : (isAudio ? ["#0c2838", "#111216"] : ["#1e293b", "#111216"])
      });
    }
    return out;
  }

  function parseAddonManifestObject(obj, sourceUrl, customName) {
    if (!obj || typeof obj !== "object") return null;
    const rawType = String(obj.providerType || obj.type || "").toLowerCase();
    if (!obj.manifestVersion && !obj.providerType) return null;
    const name = String(customName || obj.name || "Complemento").trim();
    const description = stripHtml(obj.description || "");
    const version = stripHtml(obj.version || "1.0.0");
    const modules = obj.modules && typeof obj.modules === "object" ? obj.modules : null;
    const liveTermIds = sanitizeLiveTermIds(obj.liveTermIds);
    const extraLive = sanitizeExtraLive(obj.extraLive);

    if (rawType === "demo_cc") {
      return {
        id: "demo_cc",
        name: name || "Catálogo Libre (Creative Commons)",
        description: description || "Cortometrajes abiertos de Blender Foundation.",
        version,
        type: "demo_cc",
        url: "builtin://creative-commons",
        manifestUrl: sourceUrl || "",
        modules,
        createdAt: Date.now()
      };
    }

    if (rawType === "drupal_vod") {
      const origin = normalizeUserUrl(obj.baseUrl || "");
      if (!origin) return null;
      let parsedOrigin;
      try {
        parsedOrigin = new URL(origin).origin;
      } catch (_) {
        return null;
      }
      const baseUrlHls = obj.baseUrlHls && String(obj.baseUrlHls).includes("[node:field_asset_id]")
        ? safeMediaUrl(obj.baseUrlHls)
        : "";
      return {
        id: makeProviderId("cms", parsedOrigin),
        name,
        description,
        version,
        type: "drupal_vod",
        baseUrl: parsedOrigin,
        baseUrlHls,
        liveTermIds,
        extraLive,
        manifestUrl: sourceUrl || "",
        modules,
        createdAt: Date.now()
      };
    }

    if (rawType === "m3u" || rawType === "json_catalog") {
      const targetUrl = normalizeUserUrl(obj.url || obj.baseUrl || "");
      if (!targetUrl) return null;
      return {
        id: makeProviderId(rawType === "m3u" ? "m3u" : "json", targetUrl),
        name,
        description,
        version,
        type: rawType,
        url: targetUrl,
        extraLive,
        manifestUrl: sourceUrl || "",
        modules,
        createdAt: Date.now()
      };
    }
    return null;
  }

  function parseOpenRtvUri(raw) {
    const s = String(raw || "").trim();
    if (!/^openrtv:\/\//i.test(s)) return null;
    try {
      const u = new URL(s);
      const manifest = (u.searchParams.get("manifest") || u.searchParams.get("url") || "").trim();
      const config = (u.searchParams.get("config") || "").trim();
      const name = (u.searchParams.get("name") || "").trim();
      if (!manifest && !config) return null;
      return { manifest, config, name };
    } catch (_) {
      return null;
    }
  }

  function decodeAddonConfig(b64) {
    try {
      const raw = String(b64 || "").trim();
      if (!raw) return { ok: false, error: "Configuración vacía." };
      let norm = raw.replace(/-/g, "+").replace(/_/g, "/");
      while (norm.length % 4) norm += "=";
      const bin = atob(norm);
      let jsonText = bin;
      if (typeof TextDecoder === "function") {
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        jsonText = new TextDecoder("utf-8").decode(bytes);
      }
      const parsed = JSON.parse(jsonText);
      const provider = parseAddonManifestObject(parsed, "", "");
      if (!provider) {
        return { ok: false, error: "El enlace de configuración no contiene un complemento válido." };
      }
      return { ok: true, provider };
    } catch (_) {
      return { ok: false, error: "No se pudo leer la configuración del complemento." };
    }
  }

  async function probeProvider(rawUrl, customName) {
    const urlStr = normalizeUserUrl(rawUrl);
    if (!urlStr) {
      return { ok: false, error: "Ingresa una URL HTTPS válida (ej. https://tu-servidor.com)." };
    }
    let u;
    try {
      u = new URL(urlStr);
    } catch (_) {
      return { ok: false, error: "La URL no tiene un formato válido." };
    }
    const origin = u.origin;
    const fallbackName = String(customName || "").trim() || u.hostname.replace(/^www\./i, "");

    // 1) Try direct fetch (handles addon manifests, M3U, JSON catalogs, and direct Drupal section URLs)
    try {
      const txt = await fetchTextWithTimeout(urlStr, 10000);
      const trimmed = txt.trim();
      if (trimmed.startsWith("#EXTM3U") || /\.(m3u8?|pls)(\?|$)/i.test(u.pathname)) {
        const parsed = parseM3uText(trimmed);
        if (!parsed.length) {
          return { ok: false, error: "La lista M3U no contiene canales reproducibles válidos (HTTPS)." };
        }
        return {
          ok: true,
          provider: {
            id: makeProviderId("m3u", urlStr),
            name: fallbackName,
            type: "m3u",
            url: urlStr,
            count: parsed.length,
            createdAt: Date.now()
          }
        };
      }
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        const json = JSON.parse(trimmed);
        if (json && !Array.isArray(json) && (json.manifestVersion || json.providerType)) {
          const manifestProvider = parseAddonManifestObject(json, urlStr, customName);
          if (!manifestProvider) {
            return { ok: false, error: "El manifiesto del complemento no es compatible." };
          }
          if (manifestProvider.type === "drupal_vod" && !manifestProvider.baseUrlHls) {
            try {
              const cfgTxt = await fetchTextWithTimeout(`${manifestProvider.baseUrl}/api/v1/app-mobile-config`, 6000);
              const cfg = JSON.parse(cfgTxt);
              if (cfg && cfg.base_url_hls && String(cfg.base_url_hls).includes("[node:field_asset_id]")) {
                manifestProvider.baseUrlHls = safeMediaUrl(cfg.base_url_hls);
              }
            } catch (_) {}
          }
          return { ok: true, provider: manifestProvider };
        }
        if (json && Array.isArray(json.widgets)) {
          let baseUrlHls = "";
          if (json.base_url_hls && String(json.base_url_hls).includes("[node:field_asset_id]")) {
            baseUrlHls = safeMediaUrl(json.base_url_hls);
          }
          if (!baseUrlHls) {
            try {
              const cfgTxt = await fetchTextWithTimeout(`${origin}/api/v1/app-mobile-config`, 6000);
              const cfg = JSON.parse(cfgTxt);
              if (cfg && cfg.base_url_hls && String(cfg.base_url_hls).includes("[node:field_asset_id]")) {
                baseUrlHls = safeMediaUrl(cfg.base_url_hls);
              }
            } catch (_) {}
          }
          return {
            ok: true,
            provider: {
              id: makeProviderId("cms", origin),
              name: fallbackName,
              type: "drupal_vod",
              baseUrl: origin,
              baseUrlHls,
              createdAt: Date.now()
            }
          };
        }
        if (json && (Array.isArray(json.rows) || Array.isArray(json.items) || Array.isArray(json.hero) || Array.isArray(json.live) || Array.isArray(json))) {
          return {
            ok: true,
            provider: {
              id: makeProviderId("json", urlStr),
              name: fallbackName,
              type: "json_catalog",
              url: urlStr,
              createdAt: Date.now()
            }
          };
        }
      }
    } catch (_) {
      // Fall through to Drupal VOD origin probing
    }

    // 2) Probe origin as a Drupal VOD CMS endpoint
    try {
      const secTxt = await fetchTextWithTimeout(`${origin}/api/v1/taxonomy_term/secciones/74`, 10000);
      const secJson = JSON.parse(secTxt);
      if (secJson && Array.isArray(secJson.widgets)) {
        let baseUrlHls = "";
        if (secJson.base_url_hls && String(secJson.base_url_hls).includes("[node:field_asset_id]")) {
          baseUrlHls = safeMediaUrl(secJson.base_url_hls);
        }
        if (!baseUrlHls) {
          try {
            const cfgTxt = await fetchTextWithTimeout(`${origin}/api/v1/app-mobile-config`, 6000);
            const cfg = JSON.parse(cfgTxt);
            if (cfg && cfg.base_url_hls && String(cfg.base_url_hls).includes("[node:field_asset_id]")) {
              baseUrlHls = safeMediaUrl(cfg.base_url_hls);
            }
          } catch (_) {}
        }
        return {
          ok: true,
          provider: {
            id: makeProviderId("cms", origin),
            name: fallbackName,
            type: "drupal_vod",
            baseUrl: origin,
            baseUrlHls,
            createdAt: Date.now()
          }
        };
      }
    } catch (_) {}

    return {
      ok: false,
      error: "No se pudo detectar un catálogo compatible (CMS, JSON o M3U) en esa URL."
    };
  }

  function setMemCache(key, entry) {
    if (memCache.has(key)) memCache.delete(key);
    memCache.set(key, entry);
    while (memCache.size > MAX_MEM_CACHE) {
      const oldest = memCache.keys().next().value;
      memCache.delete(oldest);
    }
  }

  function scheduleIdle(fn) {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(fn, { timeout: 1500 });
    } else {
      setTimeout(fn, 16);
    }
  }

  function pruneApiStorage() {
    try {
      const entries = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(CACHE_PREFIX)) continue;
        try {
          const parsed = JSON.parse(localStorage.getItem(k) || "{}");
          entries.push({ k, ts: parsed.ts || 0 });
        } catch (_) {
          entries.push({ k, ts: 0 });
        }
      }
      if (entries.length <= MAX_STORAGE_CACHE) return;
      entries.sort((a, b) => a.ts - b.ts);
      const removeCount = entries.length - MAX_STORAGE_CACHE;
      for (let i = 0; i < removeCount; i++) {
        localStorage.removeItem(entries[i].k);
      }
    } catch (_) {}
  }

  function clearCache() {
    memCache.clear();
    try {
      const toDelete = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith(CACHE_PREFIX) || k === HOME_NORM_KEY)) toDelete.push(k);
      }
      toDelete.forEach((k) => localStorage.removeItem(k));
    } catch (_) {}
  }

  function stripHtml(html) {
    if (!html) return "";
    return String(html)
      .replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, '"')
      .replace(/&#039;/gi, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/\s+/g, " ")
      .trim();
  }

  function safeMediaUrl(raw) {
    if (!raw || typeof raw !== "string") return "";
    let s = raw.trim();
    if (!s || s === "null" || s === "undefined") return "";
    if (s.startsWith("//")) s = "https:" + s;
    if (s.startsWith("http://")) s = "https://" + s.slice(7);
    if (!s.startsWith("https://")) return "";
    try {
      const u = new URL(s);
      const parts = u.pathname.split("/").map((seg) => {
        if (!seg) return "";
        try {
          const decoded = decodeURIComponent(seg);
          return encodeURIComponent(decoded).replace(/%3A/gi, ":");
        } catch (_) {
          return encodeURIComponent(seg).replace(/%3A/gi, ":");
        }
      });
      u.pathname = parts.join("/");
      const normalized = u.toString();
      return s.includes("[node:field_asset_id]")
        ? normalized.replace(/%5Bnode:field_asset_id%5D/gi, "[node:field_asset_id]")
        : normalized;
    } catch (_) {
      return s.replace(/ /g, "%20");
    }
  }

  function readStorageCache(key) {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Date.now() - parsed.ts < CACHE_TTL_MS) {
        return parsed.data;
      }
      localStorage.removeItem(CACHE_PREFIX + key);
    } catch (_) {}
    return null;
  }

  function writeStorageCache(key, data) {
    scheduleIdle(() => {
      try {
        localStorage.setItem(
          CACHE_PREFIX + key,
          JSON.stringify({ ts: Date.now(), data })
        );
        pruneApiStorage();
      } catch (_) {
        pruneApiStorage();
      }
    });
  }

  function readHomeNormCache(maxAgeMs) {
    try {
      const raw = localStorage.getItem(HOME_NORM_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.data && Date.now() - parsed.ts < maxAgeMs) {
        return parsed.data;
      }
    } catch (_) {}
    return null;
  }

  function writeHomeNormCache(data) {
    scheduleIdle(() => {
      try {
        localStorage.setItem(HOME_NORM_KEY, JSON.stringify({ ts: Date.now(), data }));
      } catch (_) {}
    });
  }

  function getHomeCachedSync() {
    const p = getActiveProvider();
    if (!p) return null;
    if (p.type === "demo_cc") {
      return buildDemoHome();
    }
    const mem = memCache.get(cacheKeyForProvider("home_norm"));
    if (mem && mem.data) return mem.data;
    const raw = readHomeNormCache(STALE_TTL_MS);
    if (raw && raw.providerId === p.id) return raw;
    return null;
  }

  const inFlight = new Map();

  function fetchJson(url, cacheKey, skipCache) {
    if (!skipCache && cacheKey) {
      const mem = memCache.get(cacheKey);
      if (mem && Date.now() - mem.ts < CACHE_TTL_MS) return Promise.resolve(mem.data);
      const disk = readStorageCache(cacheKey);
      if (disk) {
        setMemCache(cacheKey, { ts: Date.now(), data: disk });
        return Promise.resolve(disk);
      }
    }

    const dedupeKey = cacheKey || url;
    if (!skipCache && inFlight.has(dedupeKey)) {
      return inFlight.get(dedupeKey);
    }

    const promise = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      try {
        const res = await fetch(url, {
          method: "GET",
          signal: controller.signal,
          headers: { Accept: "application/json" }
        });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const data = await res.json();
        if (cacheKey) {
          setMemCache(cacheKey, { ts: Date.now(), data });
          writeStorageCache(cacheKey, data);
        }
        return data;
      } finally {
        clearTimeout(timer);
        inFlight.delete(dedupeKey);
      }
    })();

    if (!skipCache) inFlight.set(dedupeKey, promise);
    return promise;
  }

  function extractBrandName(obj) {
    if (!obj) return "";
    if (typeof obj.brand === "string") return obj.brand;
    if (obj.brand && obj.brand.name) return obj.brand.name;
    if (Array.isArray(obj.taxonomy)) {
      const b = obj.taxonomy.find((t) => t.vid === "brands");
      if (b && b.value) return b.value;
    }
    return "";
  }

  function extractCategoryName(obj) {
    if (!obj) return "";
    if (typeof obj.category === "string") return obj.category;
    if (obj.category && obj.category.name) return obj.category.name;
    if (Array.isArray(obj.taxonomy)) {
      const c = obj.taxonomy.find((t) => t.vid === "categories");
      if (c && c.value) return c.value;
    }
    return "";
  }

  function extractRating(obj) {
    if (!obj) return "";
    if (typeof obj.rating === "string") return obj.rating;
    if (obj.rating && obj.rating.value) return obj.rating.value;
    return "";
  }

  function extractPosterUrl(item) {
    if (!item) return "";
    const img = item.image || {};
    const pa = item.poster_audio || {};
    return safeMediaUrl(
      (img.poster && img.poster.path) ||
        (pa.cover_podcast && pa.cover_podcast.path) ||
        (pa.poster && pa.poster.path) ||
        (img.cover_podcast && img.cover_podcast.path) ||
        (img.cover && img.cover.path) ||
        (img.cover_desktop && img.cover_desktop.path) ||
        (img.cover_mobile && img.cover_mobile.path) ||
        (img.poster_large && img.poster_large.path) ||
        ""
    );
  }

  function extractBackdropUrl(item) {
    if (!item) return "";
    const img = item.image || {};
    const resImg = (item.resource && item.resource.image) || {};
    return safeMediaUrl(
      (resImg.cover_desktop && resImg.cover_desktop.path) ||
        (img.cover_desktop && img.cover_desktop.path) ||
        (img.poster_large && img.poster_large.path) ||
        (img.cover && img.cover.path) ||
        (resImg.cover_podcast && resImg.cover_podcast.path) ||
        (img.poster && img.poster.path) ||
        ""
    );
  }

  function isAudioType(item) {
    const ct = String(item.content_type || item.type || "").toLowerCase();
    const cat = extractCategoryName(item).toLowerCase();
    const slug = String(item.slug || "").toLowerCase();
    return (
      ct.includes("audio") ||
      cat.includes("podcast") ||
      cat.includes("pódcast") ||
      cat.includes("al oído") ||
      slug.includes("al-oido") ||
      slug.includes("podcast")
    );
  }

  function normalizeCard(raw) {
    if (!raw) return null;
    const relObj = raw.related_content && typeof raw.related_content === "object" ? raw.related_content : {};
    const relId = (typeof raw.related_content === "string" || typeof raw.related_content === "number")
      ? String(raw.related_content)
      : relObj.id;
    const id = String(raw.id || relId || "").trim();
    const slug = String(relObj.slug || raw.slug || "").trim();
    if (!id && !slug) return null;

    const cleanSlug = slug.startsWith("http")
      ? (() => {
          try {
            return new URL(slug).pathname;
          } catch (_) {
            return "";
          }
        })()
      : slug;

    if (cleanSlug.includes("/en-vivo/")) return null;

    const posterUrl = extractPosterUrl(raw);
    const backdropUrl = extractBackdropUrl(raw);
    const previewVideoUrl = safeMediaUrl(
      (raw.video && typeof raw.video === "object" && raw.video.video_desktop) || ""
    );
    const title = stripHtml(raw.title || "");
    if (!title) return null;

    return {
      id: id || "",
      slug: cleanSlug,
      title,
      synopsis: stripHtml(raw.micro_synopsis || raw.description || ""),
      brand: extractBrandName(raw),
      category: extractCategoryName(raw),
      rating: extractRating(raw),
      label: stripHtml(raw.label || ""),
      posterUrl: posterUrl || backdropUrl,
      backdropUrl: backdropUrl || posterUrl,
      mobileBackdropUrl: safeMediaUrl(raw.image?.cover_mobile?.path),
      previewVideoUrl,
      mediaType: isAudioType(raw) ? "audio" : "video",
      chaptersCount: Number(raw.chapters_videos || raw.chapters_audios || 0),
      isUnitary: Boolean(raw.is_unitary),
      isKids:
        cleanSlug.includes("/ninos/") ||
        extractCategoryName(raw).toLowerCase().includes("infantil") ||
        extractCategoryName(raw).toLowerCase().includes("niñ")
    };
  }

  function dedupeCards(cards) {
    const seen = new Set();
    const out = [];
    for (const c of cards) {
      if (!c) continue;
      const key = c.id ? "id:" + c.id : "slug:" + c.slug;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(c);
    }
    return out;
  }

  let cachedBaseHls = "";

  function resolveBaseUrlHls() {
    if (cachedBaseHls && cachedBaseHls.includes("[node:field_asset_id]")) return cachedBaseHls;
    const p = getActiveProvider();
    if (p && p.baseUrlHls && p.baseUrlHls.includes("[node:field_asset_id]")) {
      cachedBaseHls = safeMediaUrl(p.baseUrlHls);
      return cachedBaseHls;
    }
    return cachedBaseHls || "";
  }

  function buildDemoHome() {
    return {
      providerId: "demo_cc",
      hero: DEMO_CC_ITEMS.slice(0, 3),
      rows: [
        { id: "cc_all", title: "Películas libres (Creative Commons)", isWide: false, isAudio: false, items: DEMO_CC_ITEMS },
        { id: "cc_anim", title: "Animación abierta", isWide: false, isAudio: false, items: DEMO_CC_ITEMS.filter((i) => i.category === "Animación") }
      ],
      baseUrlHls: ""
    };
  }

  function normalizeGenericCard(raw, idx) {
    if (!raw || typeof raw !== "object") return null;
    const title = stripHtml(raw.title || raw.name || "");
    if (!title) return null;
    const streamUrl = safeMediaUrl(raw.streamUrl || raw.stream_url || raw.url || raw.hls || raw.mp4 || "");
    const posterUrl = safeMediaUrl(raw.posterUrl || raw.poster || raw.image || raw.thumbnail || raw.logo || "");
    const backdropUrl = safeMediaUrl(raw.backdropUrl || raw.backdrop || raw.cover || posterUrl);
    return {
      id: String(raw.id || `gen_${idx}`),
      slug: "",
      title,
      synopsis: stripHtml(raw.synopsis || raw.description || ""),
      brand: stripHtml(raw.brand || raw.group || ""),
      category: stripHtml(raw.category || raw.genre || ""),
      rating: stripHtml(raw.rating || ""),
      label: stripHtml(raw.label || (raw.isLive ? "EN VIVO" : "")),
      posterUrl: posterUrl || backdropUrl,
      backdropUrl: backdropUrl || posterUrl,
      coverUrl: backdropUrl || posterUrl,
      logoUrl: safeMediaUrl(raw.logoUrl || raw.logo || ""),
      previewVideoUrl: "",
      streamUrl,
      mediaType: raw.mediaType === "audio" ? "audio" : "video",
      duration: stripHtml(raw.duration || ""),
      isLive: Boolean(raw.isLive),
      isUnitary: !Array.isArray(raw.seasons) || !raw.seasons.length,
      seasons: Array.isArray(raw.seasons) ? raw.seasons : [],
      audios: Array.isArray(raw.audios) ? raw.audios : [],
      isKids: Boolean(raw.isKids || /infantil|niñ|kids/i.test(String(raw.category || "")))
    };
  }

  async function loadM3uItems(provider, force) {
    const ck = cacheKeyForProvider("m3u_raw");
    if (!force) {
      const mem = memCache.get(ck);
      if (mem && Date.now() - mem.ts < CACHE_TTL_MS) return mem.data;
    }
    const text = await fetchTextWithTimeout(provider.url, 14000);
    const items = parseM3uText(text);
    setMemCache(ck, { ts: Date.now(), data: items });
    return items;
  }

  async function loadGenericCatalog(provider, force) {
    const ck = cacheKeyForProvider("json_raw");
    const data = await fetchJson(provider.url, ck, Boolean(force));
    if (Array.isArray(data)) {
      const items = data.map(normalizeGenericCard).filter(Boolean);
      return { hero: items.slice(0, 4), rows: [{ id: "gen_all", title: provider.name || "Catálogo", isWide: false, isAudio: false, items }], live: items.filter((i) => i.isLive) };
    }
    const rows = Array.isArray(data.rows)
      ? data.rows.map((r, ri) => ({
          id: String(r.id || `row_${ri}`),
          title: stripHtml(r.title || "Catálogo"),
          isWide: Boolean(r.isWide),
          isAudio: Boolean(r.isAudio),
          items: (r.items || []).map(normalizeGenericCard).filter(Boolean)
        })).filter((r) => r.items.length)
      : [];
    const flatItems = Array.isArray(data.items) ? data.items.map(normalizeGenericCard).filter(Boolean) : [];
    if (!rows.length && flatItems.length) {
      rows.push({ id: "gen_all", title: provider.name || "Catálogo", isWide: false, isAudio: false, items: flatItems });
    }
    const hero = Array.isArray(data.hero) && data.hero.length
      ? data.hero.map(normalizeGenericCard).filter(Boolean)
      : (rows[0]?.items || flatItems).slice(0, 5);
    const live = Array.isArray(data.live)
      ? data.live.map((c, i) => Object.assign({}, normalizeGenericCard(c, i), { isLive: true })).filter(Boolean)
      : flatItems.filter((i) => i.isLive);
    return { hero, rows, live };
  }

  function persistDiscoveredBaseHls(hlsUrl) {
    if (!hlsUrl || !hlsUrl.includes("[node:field_asset_id]")) return;
    const safe = safeMediaUrl(hlsUrl);
    if (!safe) return;
    cachedBaseHls = safe;
    const st = readProviderState();
    const active = st.providers.find((p) => p && p.id === st.activeProviderId);
    if (active && active.type === "drupal_vod" && active.baseUrlHls !== safe) {
      active.baseUrlHls = safe;
      saveProviderState(st);
    }
  }

  async function getConfig(force) {
    const cmsBase = getActiveCmsBaseUrl();
    if (!cmsBase) return { baseUrlHls: cachedBaseHls };
    try {
      const cfg = await fetchJson(
        `${cmsBase}/api/v1/app-mobile-config`,
        cacheKeyForProvider("config"),
        Boolean(force)
      );
      if (cfg && cfg.base_url_hls && cfg.base_url_hls.includes("[node:field_asset_id]")) {
        persistDiscoveredBaseHls(cfg.base_url_hls);
      }
      return { baseUrlHls: cachedBaseHls };
    } catch (_) {
      return { baseUrlHls: cachedBaseHls };
    }
  }

  function parseHomePayload(data) {
    if (data && data.base_url_hls && data.base_url_hls.includes("[node:field_asset_id]")) {
      persistDiscoveredBaseHls(data.base_url_hls);
    }

    const widgets = Array.isArray(data && data.widgets) ? data.widgets : [];
    let hero = [];
    const rows = [];

    for (let i = 0; i < widgets.length; i++) {
      const w = widgets[i];
      if (!w) continue;
      const type = w.type;
      const items = w.contents || w.items || [];
      if (!Array.isArray(items) || !items.length) continue;

      if (i === 0 && type === "slider") {
        hero = dedupeCards(
          items
            .map((it) => {
              const card = normalizeCard(it);
              if (card && it.image && it.image.cover_desktop && it.image.cover_desktop.path) {
                card.backdropUrl = safeMediaUrl(it.image.cover_desktop.path);
              }
              return card;
            })
            .filter(Boolean)
        );
        continue;
      }

      if (type === "horizontalList" || type === "podcastWidget" || type === "slider") {
        const cards = dedupeCards(items.map(normalizeCard).filter(Boolean));
        if (!cards.length) continue;
        const rowTitle =
          stripHtml(w.title) ||
          (type === "podcastWidget"
            ? "Pódcast al oído"
            : type === "slider"
              ? "Destacados"
              : "Más para ver");
        if (cards.length < 3 && !stripHtml(w.title)) continue;
        rows.push({
          id: `home_row_${i}`,
          title: rowTitle,
          isWide: type === "podcastWidget" || type === "slider",
          isAudio: type === "podcastWidget",
          items: cards
        });
      }
    }

    if (!hero.length && rows.length) {
      hero = rows[0].items.slice(0, 5);
    }

    const active = getActiveProvider();
    return { providerId: active ? active.id : "", hero, rows, baseUrlHls: resolveBaseUrlHls() };
  }

  async function getHome(force) {
    const provider = getActiveProvider();
    if (!provider) {
      return { hero: [], rows: [], baseUrlHls: "", noProvider: true };
    }
    if (provider.type === "demo_cc") {
      return buildDemoHome();
    }
    if (provider.type === "m3u") {
      const items = await loadM3uItems(provider, force);
      const groups = new Map();
      items.forEach((it) => {
        const g = it.category || "Canales";
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(it);
      });
      const rows = [...groups.entries()].map(([g, list], i) => ({
        id: `m3u_row_${i}`,
        title: g,
        isWide: true,
        isAudio: false,
        items: list
      }));
      return { providerId: provider.id, hero: items.slice(0, 4), rows, baseUrlHls: "" };
    }
    if (provider.type === "json_catalog") {
      const cat = await loadGenericCatalog(provider, force);
      return { providerId: provider.id, hero: cat.hero, rows: cat.rows, baseUrlHls: "" };
    }

    const cmsBase = getActiveCmsBaseUrl();
    if (!cmsBase) return { hero: [], rows: [], baseUrlHls: "", noProvider: true };
    const memKey = cacheKeyForProvider("home_norm");
    resolveBaseUrlHls();

    if (!force) {
      const freshNorm = readHomeNormCache(CACHE_TTL_MS);
      if (freshNorm && freshNorm.providerId === provider.id) {
        setMemCache(memKey, { ts: Date.now(), data: freshNorm });
        if (freshNorm.baseUrlHls) cachedBaseHls = freshNorm.baseUrlHls;
        return freshNorm;
      }
      try {
        const prefetchedRaw =
          (window.AndroidMobile && window.AndroidMobile.consumePrefetchedHome && window.AndroidMobile.consumePrefetchedHome()) ||
          (window.AndroidTV && window.AndroidTV.consumePrefetchedHome && window.AndroidTV.consumePrefetchedHome()) ||
          "";
        if (prefetchedRaw) {
          const parsedPrefetch = JSON.parse(prefetchedRaw);
          const result = parseHomePayload(parsedPrefetch);
          setMemCache(memKey, { ts: Date.now(), data: result });
          writeHomeNormCache(result);
          return result;
        }
      } catch (_) {}
    }

    if (provider.baseUrlHls && provider.baseUrlHls.includes("[node:field_asset_id]")) {
      cachedBaseHls = safeMediaUrl(provider.baseUrlHls);
    }
    const officialHome = `${cmsBase}/api/v1/taxonomy_term/secciones/74`;
    const webHome = provider.id === web?.provider?.id && web.home && (web.backendOrigin || "") + web.home;
    const data = webHome
      ? await fetchJson(webHome, null, true).catch(() => fetchJson(officialHome, null, true))
      : await fetchJson(officialHome, null, true);
    const result = parseHomePayload(data);
    setMemCache(memKey, { ts: Date.now(), data: result });
    writeHomeNormCache(result);
    return result;
  }

  async function getKidsHome(force) {
    const provider = getActiveProvider();
    if (!provider) {
      return { hero: [], rows: [], baseUrlHls: "", noProvider: true };
    }
    if (provider.type === "demo_cc") {
      const items = DEMO_CC_ITEMS.filter((i) => i.isKids);
      return {
        providerId: "demo_cc",
        hero: items,
        rows: items.length ? [{ id: "kids_demo", title: "Para Niños", isWide: false, isAudio: false, items }] : [],
        baseUrlHls: "",
        isKidsHome: true
      };
    }
    if (provider.type === "m3u") {
      const items = (await loadM3uItems(provider, force)).filter((i) => i.isKids);
      const groups = new Map();
      items.forEach((it) => {
        const g = it.category || "Infantil";
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(it);
      });
      const rows = [...groups.entries()].map(([g, list], i) => ({
        id: `kids_m3u_row_${i}`,
        title: g,
        isWide: true,
        isAudio: false,
        items: list
      }));
      return { providerId: provider.id, hero: items.slice(0, 4), rows, baseUrlHls: "", isKidsHome: true };
    }
    if (provider.type === "json_catalog") {
      const cat = await loadGenericCatalog(provider, force);
      const hero = (cat.hero || []).filter((i) => i && i.isKids);
      const rows = (cat.rows || [])
        .map((r) => Object.assign({}, r, { items: (r.items || []).filter((i) => i && i.isKids) }))
        .filter((r) => r.items.length > 0);
      return {
        providerId: provider.id,
        hero: hero.length ? hero : (rows.length ? rows[0].items.slice(0, 5) : []),
        rows,
        baseUrlHls: "",
        isKidsHome: true
      };
    }

    const cmsBase = getActiveCmsBaseUrl();
    if (!cmsBase) return { hero: [], rows: [], baseUrlHls: "", noProvider: true };
    resolveBaseUrlHls();
    const data = await fetchJson(
      `${cmsBase}/api/v1/taxonomy_term/secciones/76`,
      cacheKeyForProvider("sec_76"),
      Boolean(force)
    );
    const widgets = Array.isArray(data && data.widgets) ? data.widgets : [];
    let hero = [];
    const rows = [];
    let heroSet = false;
    for (let i = 0; i < widgets.length; i++) {
      const w = widgets[i];
      if (!w) continue;
      const type = w.type;
      const items = w.contents || w.items || [];
      if (!Array.isArray(items) || !items.length) continue;
      if (!heroSet && type === "slider") {
        heroSet = true;
        hero = dedupeCards(
          items
            .map((it) => {
              const card = normalizeCard(it);
              if (!card) return null;
              card.isKids = true;
              if (it.image && it.image.cover_desktop && it.image.cover_desktop.path) {
                card.backdropUrl = safeMediaUrl(it.image.cover_desktop.path);
              }
              if (it.image && it.image.cover_mobile && it.image.cover_mobile.path) {
                card.mobileBackdropUrl = safeMediaUrl(it.image.cover_mobile.path);
              }
              return card;
            })
            .filter(Boolean)
        );
        continue;
      }
      if (type === "horizontalList" || type === "sliderKids" || type === "outstanding2cover" || type === "podcastWidget" || type === "slider") {
        const cards = dedupeCards(
          items
            .map((it) => {
              const card = normalizeCard(it);
              if (!card) return null;
              card.isKids = true;
              return card;
            })
            .filter(Boolean)
        );
        if (!cards.length) continue;
        rows.push({
          id: `kids_row_${i}`,
          title: stripHtml(w.title) || "Para Niños",
          isWide: type === "slider" || type === "sliderKids" || type === "podcastWidget",
          isAudio: type === "podcastWidget",
          items: cards
        });
      }
    }
    if (!hero.length && rows.length) {
      hero = rows[0].items.slice(0, 5);
    }
    return { providerId: provider.id, hero, rows, baseUrlHls: resolveBaseUrlHls(), isKidsHome: true };
  }

  async function fetchCategoryTerm(termId, cacheKey, force) {
    const cmsBase = getActiveCmsBaseUrl();
    if (!cmsBase) return [];
    const data = await fetchJson(
      `${cmsBase}/api/v1/taxonomy_term/categories/${termId}`,
      cacheKeyForProvider(cacheKey),
      Boolean(force)
    );
    const list = Array.isArray(data && data.contents) ? data.contents : [];
    return list.map(normalizeCard).filter(Boolean);
  }

  async function getCategory(tab, force) {
    const provider = getActiveProvider();
    if (!provider) return { title: "Catálogo", subtitle: "", items: [] };
    if (provider.type === "demo_cc") {
      if (tab === "infantil") return { title: "Infantil", subtitle: "Cortos abiertos para toda la familia.", items: DEMO_CC_ITEMS.filter((i) => i.isKids) };
      if (tab === "series" || tab === "podcast" || tab === "documentales") return { title: "Catálogo", subtitle: "Agrega un proveedor externo para ver más secciones.", items: [] };
      return { title: "Películas", subtitle: "Obras libres bajo licencia Creative Commons.", items: DEMO_CC_ITEMS };
    }
    if (provider.type === "m3u") {
      const items = await loadM3uItems(provider, force);
      if (tab === "podcast") return { title: "Audio y Radio", subtitle: "Emisoras y flujos de audio de tu lista.", items: items.filter((i) => i.mediaType === "audio") };
      if (tab === "infantil") return { title: "Infantil", subtitle: "Canales infantiles detectados en tu lista.", items: items.filter((i) => i.isKids) };
      return { title: provider.name || "Lista M3U", subtitle: "Elementos cargados desde tu lista.", items };
    }
    if (provider.type === "json_catalog") {
      const cat = await loadGenericCatalog(provider, force);
      const all = dedupeCards([...cat.hero, ...cat.rows.flatMap((r) => r.items)]);
      if (tab === "podcast") return { title: "Audio y Pódcast", subtitle: "", items: all.filter((i) => i.mediaType === "audio") };
      if (tab === "infantil") return { title: "Infantil", subtitle: "", items: all.filter((i) => i.isKids) };
      return { title: provider.name || "Catálogo", subtitle: "", items: all };
    }

    const cmsBase = getActiveCmsBaseUrl();
    const f = Boolean(force);
    if (tab === "peliculas") {
      const [ficcion, cortos] = await Promise.all([
        fetchCategoryTerm(4073, "cat_4073", f),
        fetchCategoryTerm(4070, "cat_4070", f).catch(() => [])
      ]);
      return {
        title: "Películas",
        subtitle: "Largometrajes y cortometrajes del proveedor.",
        items: dedupeCards([...ficcion, ...cortos])
      };
    }
    if (tab === "series") {
      const [ficcion, docs] = await Promise.all([
        fetchCategoryTerm(7, "cat_7", f),
        fetchCategoryTerm(6, "cat_6", f).catch(() => [])
      ]);
      return {
        title: "Series",
        subtitle: "Series de ficción y documentales.",
        items: dedupeCards([...ficcion, ...docs])
      };
    }
    if (tab === "documentales") {
      const [largos, cortos] = await Promise.all([
        fetchCategoryTerm(4, "cat_4", f),
        fetchCategoryTerm(4071, "cat_4071", f).catch(() => [])
      ]);
      return {
        title: "Documentales",
        subtitle: "Historias reales y relatos documentales.",
        items: dedupeCards([...largos, ...cortos])
      };
    }
    if (tab === "infantil") {
      const data = await fetchJson(
        `${cmsBase}/api/v1/taxonomy_term/secciones/76`,
        cacheKeyForProvider("sec_76"),
        f
      );
      const collected = [];
      for (const w of (data && data.widgets) || []) {
        if (!w || w.type === "banner") continue;
        for (const it of w.contents || []) {
          const c = normalizeCard(it);
          if (c) {
            c.isKids = true;
            collected.push(c);
          }
        }
      }
      return {
        title: "Infantil",
        subtitle: "Contenido familiar e infantil del proveedor.",
        items: dedupeCards(collected)
      };
    }
    if (tab === "podcast") {
      const [series, radionovelas, entrevistas, radioteatros] = await Promise.all([
        fetchCategoryTerm(10, "cat_10", f),
        fetchCategoryTerm(4074, "cat_4074", f).catch(() => []),
        fetchCategoryTerm(4075, "cat_4075", f).catch(() => []),
        fetchCategoryTerm(4885, "cat_4885", f).catch(() => [])
      ]);
      const tagged = (arr, label) =>
        arr.map((it) => Object.assign({}, it, { mediaType: "audio", category: label }));
      return {
        title: "Pódcast y audio",
        subtitle: "Series sonoras, radionovelas y entrevistas.",
        items: dedupeCards([
          ...tagged(series, "Series de audio"),
          ...tagged(radionovelas, "Radionovelas"),
          ...tagged(radioteatros, "Radioteatros"),
          ...tagged(entrevistas, "Entrevistas")
        ])
      };
    }
    return { title: "Catálogo", subtitle: "", items: [] };
  }

  async function getLiveChannels(force) {
    const provider = getActiveProvider();
    if (!provider || provider.type === "demo_cc") return [];
    if (provider.modules && provider.modules.live === false) return [];
    if (provider.type === "m3u") {
      return loadM3uItems(provider, force);
    }
    if (provider.type === "json_catalog") {
      const cat = await loadGenericCatalog(provider, force);
      return cat.live || [];
    }

    const cmsBase = getActiveCmsBaseUrl();
    if (!cmsBase) return [];
    const termIds = Array.isArray(provider.liveTermIds) && provider.liveTermIds.length
      ? sanitizeLiveTermIds(provider.liveTermIds)
      : [68, 73, 70, 71];
    const results = await Promise.all(
      termIds.map(async (termId) => {
        try {
          const data = await fetchJson(
            `${cmsBase}/api/v1/taxonomy_term/streaming/${termId}`,
            cacheKeyForProvider(`live_${termId}`),
            Boolean(force)
          );
          const ch = (data && data.channel) || {};
          const streamUrl = safeMediaUrl(ch.hls || "");
          if (!streamUrl) return null;
          const resImg = (data && data.resource && data.resource.image) || {};
          const chImg = ch.image || {};
          const coverUrl = safeMediaUrl(
            (resImg.cover_desktop && resImg.cover_desktop.path) ||
              (chImg.cover_player && chImg.cover_player.path) ||
              (chImg.cover_desktop && chImg.cover_desktop.path) ||
              ""
          );
          const logoUrl = safeMediaUrl(
            (chImg.logo_negative && chImg.logo_negative.path) ||
              (chImg.logo && chImg.logo.path) ||
              ""
          );
          let currentShow = "Transmisión en vivo 24/7";
          let schedule = "En emisión";
          if (Array.isArray(ch.grill) && ch.grill.length > 0) {
            const g0 = ch.grill[0];
            if (g0.programa) currentShow = stripHtml(g0.programa);
            if (g0.rango_de_tiempo) schedule = stripHtml(g0.rango_de_tiempo);
          }
          const title = stripHtml(ch.title || `Canal ${termId}`);
          const isAudio = /radio|radiónica|radionica|emisora/i.test(title + " " + streamUrl);
          return {
            id: `live_${termId}`,
            name: title,
            type: isAudio ? "RADIO EN VIVO" : "TV EN VIVO",
            mediaType: isAudio ? "audio" : "video",
            streamUrl,
            tagline: stripHtml(ch.description || ""),
            currentShow,
            schedule,
            coverUrl,
            logoUrl,
            palette: isAudio ? ["#0c2838", "#111216"] : ["#1e293b", "#111216"]
          };
        } catch (_) {
          return null;
        }
      })
    );

    const seenUrls = new Set();
    const merged = [];
    const extras = sanitizeExtraLive(provider.extraLive);
    for (const ch of [...results.filter(Boolean), ...extras]) {
      const key = safeMediaUrl(ch.streamUrl);
      if (!key || seenUrls.has(key)) continue;
      seenUrls.add(key);
      merged.push(ch);
    }
    merged.sort((a, b) => (a.mediaType === "video" ? 0 : 1) - (b.mediaType === "video" ? 0 : 1));
    return merged;
  }

  async function search(query) {
    const q = String(query || "").trim();
    if (!q) return [];
    const ql = q.toLowerCase();
    const provider = getActiveProvider();
    if (!provider) return [];
    if (provider.type === "demo_cc") {
      return DEMO_CC_ITEMS.filter((it) =>
        (it.title + " " + it.synopsis + " " + it.category).toLowerCase().includes(ql)
      );
    }
    if (provider.type === "m3u") {
      const items = await loadM3uItems(provider, false);
      return items.filter((it) =>
        (it.title + " " + it.category).toLowerCase().includes(ql)
      );
    }
    if (provider.type === "json_catalog") {
      const cat = await loadGenericCatalog(provider, false);
      const all = dedupeCards([...cat.hero, ...cat.rows.flatMap((r) => r.items)]);
      return all.filter((it) =>
        (it.title + " " + it.synopsis + " " + it.category).toLowerCase().includes(ql)
      );
    }

    const cmsBase = getActiveCmsBaseUrl();
    if (!cmsBase) return [];
    const url = `${cmsBase}/api/v1/search?key=${encodeURIComponent(q)}&page=0&page_size=36`;
    const data = await fetchJson(url, null, true);
    const items = [];
    for (const w of (data && data.widgets) || []) {
      for (const it of w.contents || []) {
        const c = normalizeCard(it);
        if (c) items.push(c);
      }
    }
    return dedupeCards(items);
  }

  async function resolveProductionIdBySlug(slug) {
    const cmsBase = getActiveCmsBaseUrl();
    if (!cmsBase) return "";
    const clean = slug.startsWith("/") ? slug : "/" + slug;
    const data = await fetchJson(
      `${cmsBase}/router/translate-path?path=${encodeURIComponent(clean)}`,
      cacheKeyForProvider(`route_${clean}`)
    );
    return data && data.entity && data.entity.id ? String(data.entity.id) : "";
  }

  async function getProductionDetail(idOrSlug, fallbackCard) {
    const provider = getActiveProvider();
    if (provider && provider.type !== "drupal_vod") {
      const card = fallbackCard || (provider.type === "demo_cc" ? DEMO_CC_ITEMS.find((i) => i.id === String(idOrSlug)) : null);
      if (card) {
        return Object.assign({
          seasons: [],
          audios: [],
          related: [],
          techSheet: {},
          geoblocked: false,
          baseUrlHls: "",
          cmsBaseUrl: ""
        }, card);
      }
      throw new Error("Título no encontrado en el proveedor activo");
    }

    const cmsBase = getActiveCmsBaseUrl();
    if (!cmsBase) throw new Error("No hay proveedor CMS configurado");

    let prodId = "";
    if (idOrSlug && /^\d+$/.test(String(idOrSlug))) {
      prodId = String(idOrSlug);
    } else if (fallbackCard && fallbackCard.id && /^\d+$/.test(String(fallbackCard.id))) {
      prodId = String(fallbackCard.id);
    } else {
      const slug = (fallbackCard && fallbackCard.slug) || String(idOrSlug || "");
      if (slug) {
        prodId = await resolveProductionIdBySlug(slug);
      }
    }
    if (!prodId) throw new Error("No se encontró el ID de la producción");

    const data = await fetchJson(
      `${cmsBase}/api/v1/node/production/${prodId}`,
      cacheKeyForProvider(`prod_${prodId}`)
    );
    if (data && data.base_url_hls && data.base_url_hls.includes("[node:field_asset_id]")) {
      cachedBaseHls = safeMediaUrl(data.base_url_hls) || cachedBaseHls;
    }

    const res = data.resource || {};
    const resImg = res.image || {};
    const backdropUrl = safeMediaUrl(
      (resImg.cover_desktop && resImg.cover_desktop.path) ||
        (resImg.cover_podcast && resImg.cover_podcast.path) ||
        (fallbackCard && fallbackCard.backdropUrl) ||
        ""
    );
    const posterUrl = safeMediaUrl(
      (resImg.poster && resImg.poster.path) ||
        (resImg.cover_podcast && resImg.cover_podcast.path) ||
        (fallbackCard && fallbackCard.posterUrl) ||
        backdropUrl
    );
    const logoUrl = safeMediaUrl((res.logo && res.logo.path) || "");

    const isAudio =
      String(data.type || "").toLowerCase().includes("audio") ||
      (Array.isArray(data.audios) && data.audios.length > 0 && !data.video);

    const videoObj = data.video || null;
    const videoAssetId =
      videoObj && videoObj.assetid && String(videoObj.assetid) !== "null"
        ? String(videoObj.assetid).trim()
        : "";
    const videoDuration = videoObj && videoObj.duration ? String(videoObj.duration) : "";
    const previewVideoUrl = safeMediaUrl(
      (res.video && typeof res.video === "object" && res.video.video_desktop) ||
        (fallbackCard && fallbackCard.previewVideoUrl) ||
        ""
    );
    const trailerObj = data.trailer || null;
    const trailerAssetId =
      trailerObj && trailerObj.assetid && String(trailerObj.assetid) !== "null"
        ? String(trailerObj.assetid).trim()
        : "";

    // Seasons (series video)
    const seasons = [];
    for (const w of data.widgets || []) {
      if (w && w.type === "seasonList" && Array.isArray(w.contents)) {
        w.contents.forEach((sec, sIdx) => {
          const eps = [];
          for (const ep of sec.contents || []) {
            if (!ep || !ep.id) continue;
            const epThumb = safeMediaUrl(
              (ep.image && ep.image.cover && ep.image.cover.path) || backdropUrl || posterUrl
            );
            eps.push({
              episodeId: String(ep.id),
              videoNodeId: String(ep.id),
              num: ep.chapter_number || eps.length + 1,
              title: stripHtml(ep.subtitle || ep.title || `Capítulo ${eps.length + 1}`),
              label: stripHtml(ep.title || ""),
              synopsis: stripHtml(typeof ep.description === "string" ? ep.description : typeof ep.summary === "string" ? ep.summary : ""),
              duration: stripHtml(ep.duration || ""),
              artworkUrl: epThumb,
              streamUrl: "",
              assetId: ""
            });
          }
          if (eps.length > 0) {
            const rawTitle = stripHtml(sec.title || "");
            seasons.push({
              index: sIdx,
              title:
                !rawTitle || rawTitle.toLowerCase() === "sin temporada"
                  ? `Temporada ${sec.season || sIdx + 1}`
                  : rawTitle,
              episodes: eps
            });
          }
        });
      }
    }

    // Audios (podcasts / radionovelas)
    const audios = [];
    if (Array.isArray(data.audios)) {
      data.audios.forEach((a, idx) => {
        if (!a || !a.file) return;
        const streamUrl = safeMediaUrl(a.file);
        if (!streamUrl) return;
        const thumb = safeMediaUrl(
          (a.thumbnail && a.thumbnail.cover_podcast && a.thumbnail.cover_podcast.path) ||
            (resImg.cover_podcast && resImg.cover_podcast.path) ||
            posterUrl
        );
        audios.push({
          episodeId: String(a.id || idx + 1),
          num: a.chapter || idx + 1,
          title: stripHtml(a.title || `Episodio ${idx + 1}`),
          summary: stripHtml(a.description || ""),
          duration: stripHtml(a.duration || ""),
          artworkUrl: thumb,
          streamUrl,
          assetId: "",
          videoNodeId: ""
        });
      });
    }

    // Related items
    let related = [];
    for (const w of data.widgets || []) {
      if (w && w.type === "horizontalList" && Array.isArray(w.contents)) {
        related = related.concat(w.contents.map(normalizeCard).filter(Boolean));
      }
    }
    related = dedupeCards(related).filter((r) => r.id !== prodId).slice(0, 8);

    const geoblocked =
      Array.isArray(data.geoblocking) && data.geoblocking.length > 0;

    const techSheet = parseTechnicalSheet(data.infoAdditional);

    return {
      id: prodId,
      slug: String(data.slug || (fallbackCard && fallbackCard.slug) || ""),
      title: stripHtml(data.title || (fallbackCard && fallbackCard.title) || ""),
      synopsis: stripHtml(
        data.longDescription || data.description || (fallbackCard && fallbackCard.synopsis) || ""
      ),
      brand: extractBrandName(data),
      category: extractCategoryName(data),
      rating: extractRating(data),
      posterUrl,
      backdropUrl,
      logoUrl,
      mediaType: isAudio ? "audio" : "video",
      isUnitary: Boolean(data.unitary) && !isAudio,
      videoAssetId,
      trailerAssetId,
      previewVideoUrl,
      duration: videoDuration,
      seasons,
      audios,
      related,
      techSheet,
      geoblocked,
      baseUrlHls: resolveBaseUrlHls(),
      cmsBaseUrl: cmsBase
    };
  }

  /* ===================== Amazon X-Ray / Public Metadata Engine ===================== */
  const EXT_CACHE_PREFIX = "rtvc_ext_v1_";
  const EXT_META_TTL_MS = 24 * 60 * 60 * 1000;   // 24h
  const NEG_META_TTL_MS = 60 * 60 * 1000;        // 1h negative cache
  const PERSON_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7d
  const MAX_EXT_ENTRIES = 120;
  const extMemCache = new Map();
  const extInFlight = new Map();

  function pruneStorageCaches() {
    try {
      const now = Date.now();
      const staleKeys = [];
      const extEntries = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (
          k === "rtvc_preview_muted_v2" ||
          k.startsWith("rtvc_ext_v1_p_") ||
          k.startsWith("rtvc_ext_v1_p2_") ||
          k.startsWith("rtvc_ext_v1_meta_")
        ) {
          staleKeys.push(k);
          continue;
        }
        if (k.startsWith(CACHE_PREFIX)) {
          try {
            const p = JSON.parse(localStorage.getItem(k) || "null");
            if (!p || now - (p.ts || 0) >= CACHE_TTL_MS) staleKeys.push(k);
          } catch (_) {
            staleKeys.push(k);
          }
          continue;
        }
        if (k.startsWith(EXT_CACHE_PREFIX)) {
          try {
            const p = JSON.parse(localStorage.getItem(k) || "null");
            const isPerson = k.startsWith(EXT_CACHE_PREFIX + "p4_");
            const isNeg = p && p.data && p.data._empty;
            const ttl = isPerson ? PERSON_TTL_MS : isNeg ? NEG_META_TTL_MS : EXT_META_TTL_MS;
            if (!p || now - (p.ts || 0) >= ttl) {
              staleKeys.push(k);
            } else {
              extEntries.push({ k, ts: p.ts || 0 });
            }
          } catch (_) {
            staleKeys.push(k);
          }
        }
      }
      staleKeys.forEach((k) => localStorage.removeItem(k));
      if (extEntries.length > MAX_EXT_ENTRIES) {
        extEntries.sort((a, b) => a.ts - b.ts);
        extEntries.slice(0, extEntries.length - MAX_EXT_ENTRIES).forEach((e) => {
          localStorage.removeItem(e.k);
          extMemCache.delete(e.k.slice(EXT_CACHE_PREFIX.length));
        });
      }
    } catch (_) {}
  }

  setTimeout(() => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(pruneStorageCaches, { timeout: 3000 });
    } else {
      pruneStorageCaches();
    }
  }, 3500);

  async function mapWithConcurrency(items, limit, fn) {
    const results = new Array(items.length);
    let nextIdx = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (nextIdx < items.length) {
        const i = nextIdx++;
        results[i] = await fn(items[i], i);
      }
    });
    await Promise.all(workers);
    return results;
  }

  function readExtCache(key, ttlMs) {
    const m = extMemCache.get(key);
    if (m) {
      const effectiveTtl = m.data && m.data._empty ? Math.min(ttlMs, NEG_META_TTL_MS) : ttlMs;
      if (Date.now() - m.ts < effectiveTtl) return m.data;
    }
    try {
      const raw = localStorage.getItem(EXT_CACHE_PREFIX + key);
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (p) {
        const effectiveTtl = p.data && p.data._empty ? Math.min(ttlMs, NEG_META_TTL_MS) : ttlMs;
        if (Date.now() - p.ts < effectiveTtl) {
          extMemCache.set(key, p);
          return p.data;
        }
      }
      localStorage.removeItem(EXT_CACHE_PREFIX + key);
    } catch (_) {}
    return null;
  }

  function writeExtCache(key, data) {
    const entry = { ts: Date.now(), data };
    extMemCache.set(key, entry);
    try {
      localStorage.setItem(EXT_CACHE_PREFIX + key, JSON.stringify(entry));
    } catch (_) {}
  }

  function normText(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function splitNamesList(raw) {
    return String(raw || "")
      .replace(/\.\s*$/, "")
      .split(/,|;|\sy\s/i)
      .map((x) => x.replace(/\.$/, "").trim())
      .filter((x) => x.length >= 2 && x.length <= 50 && !/^(y otros|etc|entre otros)$/i.test(x));
  }

  function parseTechnicalSheet(infoAdditional) {
    const out = {
      directors: [],
      cast: [],
      writers: [],
      producers: [],
      year: "",
      country: "",
      runtime: "",
      genres: [],
      fields: []
    };
    if (!Array.isArray(infoAdditional) || !infoAdditional.length) return out;
    const rawHtml = infoAdditional.map((x) => (x && x.value) || "").join("\n");
    const lines = rawHtml
      .replace(/<\/li>|<\/p>|<br\s*\/?>/gi, "\n")
      .split("\n")
      .map(stripHtml)
      .filter(Boolean);

    for (const line of lines) {
      const m = line.match(/^([^:]{2,28}):\s*(.+)$/);
      if (!m) continue;
      const key = normText(m[1]);
      const val = m[2].replace(/\.\s*$/, "").trim();
      if (!val) continue;
      out.fields.push([m[1].trim(), val]);
      if (/^(director(a|es|as)?|direccion)( general)?$/.test(key)) {
        out.directors = out.directors.concat(splitNamesList(val));
      } else if (key.includes("reparto") || key.includes("elenco") || key.includes("protagonistas")) {
        out.cast = out.cast.concat(splitNamesList(val));
      } else if (key.includes("guion")) {
        out.writers = out.writers.concat(splitNamesList(val));
      } else if (key.includes("productor")) {
        out.producers = out.producers.concat(splitNamesList(val));
      } else if (/^ano(?: de (?:produccion|realizacion|lanzamiento|emision))?$/.test(key) || key.includes("estreno")) {
        const ym = val.match(/\b(19|20)\d{2}\b/);
        if (ym && !out.year) out.year = ym[0];
      } else if (key.includes("pais")) {
        if (!out.country) out.country = val;
      } else if (key.includes("duracion")) {
        if (!out.runtime) out.runtime = val;
      } else if (key.includes("genero")) {
        out.genres = out.genres.concat(val.split(/[,/]/).map((g) => g.trim()).filter(Boolean));
      }
    }
    const uniq = (arr) => Array.from(new Set(arr));
    out.directors = uniq(out.directors);
    out.cast = uniq(out.cast);
    out.writers = uniq(out.writers);
    out.producers = uniq(out.producers);
    out.genres = uniq(out.genres);
    return out;
  }

  async function fetchJsonWithTimeout(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs || 6000);
    try {
      const res = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
      if (!res.ok) return null;
      return await res.json();
    } catch (_) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  let rankingRequest;
  let rankingCache;
  async function callStatsFunction(name, params) {
    const bridge = window.RTVC_WEB || window.AndroidTV || window.AndroidMobile;
    const base = bridge?.getRankingsUrl?.();
    const key = bridge?.getSupabasePublishableKey?.();
    if (!base || !key) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    try {
      const response = await fetch(`${base}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: { apikey: key, "Content-Type": "application/json" },
        body: JSON.stringify(params),
        signal: controller.signal
      });
      return response.ok ? await response.json() : null;
    } catch (_) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function syncTitleReaction(id, viewer, vote, write) {
    return callStatsFunction("rtvc_reaction", {
      p_title: String(id), p_voter: viewer, p_write: write, p_vote: vote ?? null
    });
  }

  function getRankings() {
    if (rankingCache && rankingCache.until > Date.now()) return Promise.resolve(rankingCache.data);
    if (!rankingRequest) {
      rankingRequest = callStatsFunction("rtvc_rankings", {}).then((data) => {
        const ranking = data && Array.isArray(data.week?.items) && Array.isArray(data.month?.items) ? data : null;
        rankingCache = { data: ranking, until: Date.now() + (ranking ? 120_000 : 30_000) };
        return ranking;
      }).finally(() => { rankingRequest = null; });
    }
    return rankingRequest;
  }

  function titleOverlapScore(a, b) {
    const na = normText(a);
    const nb = normText(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    const wa = na.split(" ").filter((w) => w.length >= 2);
    const wb = new Set(nb.split(" ").filter((w) => w.length >= 2));
    if (!wa.length || !wb.size) return 0;
    let hits = 0;
    for (const w of wa) if (wb.has(w)) hits++;
    return hits / Math.max(wa.length, wb.size);
  }

  function splitMergedCastNames(tsCast, matchedCast) {
    const out = [];
    const known = (matchedCast || []).filter((n) => n && normText(n).split(" ").length >= 2);
    for (const raw of tsCast || []) {
      const words = String(raw || "").trim().split(/\s+/).filter(Boolean);
      if (words.length >= 4 && known.length) {
        const rawNorm = normText(raw);
        let didSplit = false;
        for (const kn of known) {
          const knNorm = normText(kn);
          const idx = rawNorm.indexOf(knNorm);
          if (idx === -1 || rawNorm === knNorm) continue;
          const knWordCount = knNorm.split(" ").length;
          if (idx === 0 && words.length - knWordCount >= 2) {
            out.push(words.slice(0, knWordCount).join(" "));
            out.push(words.slice(knWordCount).join(" "));
            didSplit = true;
            break;
          }
          if (idx + knNorm.length === rawNorm.length && words.length - knWordCount >= 2) {
            out.push(words.slice(0, words.length - knWordCount).join(" "));
            out.push(words.slice(words.length - knWordCount).join(" "));
            didSplit = true;
            break;
          }
        }
        if (didSplit) continue;
      }
      out.push(raw);
    }
    return out;
  }

  function isValidMovieMatch(cleanTitle, m, candName, ts) {
    if (!m) return false;
    const score = titleOverlapScore(cleanTitle, m.name || candName || "");
    const candDirs = Array.isArray(m.director) ? m.director.map(normText) : [];
    const techDirs = (ts.directors || []).map(normText);
    const dirMatch = techDirs.some((td) => td && candDirs.some((cd) => cd.includes(td) || td.includes(cd)));
    const candYear = String(m.year || m.releaseInfo || "").slice(0, 4);
    const yearMatch = ts.year && candYear && Math.abs(Number(ts.year) - Number(candYear)) <= 1;
    const isColombia = normText(m.country || "").includes("colombia");
    const candCast = Array.isArray(m.cast) ? m.cast.map(normText) : [];
    const techCast = (ts.cast || []).map(normText);
    const castOverlap = techCast.some((tc) => tc.length >= 5 && candCast.some((cc) => cc.includes(tc) || tc.includes(cc)));
    return Boolean(
      dirMatch ||
      (yearMatch && isColombia) ||
      (yearMatch && castOverlap) ||
      (score >= 0.65 && normText(cleanTitle).length >= 5 && isColombia) ||
      (score >= 0.9 && normText(cleanTitle).length >= 6)
    );
  }

  function getExternalMetadata(item) {
    if (!item || !item.title || item.mediaType === "audio") return Promise.resolve(null);
    const cacheKey = "meta5_" + normText(item.id || item.title).slice(0, 48);
    const cached = readExtCache(cacheKey, EXT_META_TTL_MS);
    if (cached) return Promise.resolve(cached._empty ? null : cached);
    if (extInFlight.has(cacheKey)) return extInFlight.get(cacheKey);

    const p = _fetchExternalMetadata(item, cacheKey).finally(() => extInFlight.delete(cacheKey));
    extInFlight.set(cacheKey, p);
    return p;
  }

  async function findImdbTitle(cleanTitle, cinType, ts) {
    let matched = null;
    // Source 1: Cinemeta catalog search
    if (normText(cleanTitle).length >= 3) {
      const searchUrl = `https://v3-cinemeta.strem.io/catalog/${cinType}/top/search=${encodeURIComponent(cleanTitle)}.json`;
      const sr = await fetchJsonWithTimeout(searchUrl, 5000);
      const metas = (sr && Array.isArray(sr.metas)) ? sr.metas.slice(0, 4) : [];

      for (const cand of metas.slice(0, 3)) {
        if (!cand || !cand.id) continue;
        const metaResp = await fetchJsonWithTimeout(`https://v3-cinemeta.strem.io/meta/${cinType}/${cand.id}.json`, 5000);
        const m = metaResp && metaResp.meta;
        if (isValidMovieMatch(cleanTitle, m, cand.name, ts)) {
          matched = m;
          break;
        }
      }
    }

    // Source 2: IMDb Suggest (tt...) -> direct Cinemeta meta/{type}/{ttId}
    if (!matched && normText(cleanTitle).length >= 3) {
      const sug = await fetchJsonWithTimeout(
        `${METADATA_PROXY}/proxy/imdb-suggest?q=${encodeURIComponent(cleanTitle)}`,
        5000
      );
      const cands = (sug && Array.isArray(sug.d))
        ? sug.d.filter((x) => {
            if (!x || !String(x.id || "").startsWith("tt")) return false;
            const sc = titleOverlapScore(cleanTitle, x.l || "");
            const ym = ts.year && x.y && Math.abs(Number(ts.year) - Number(x.y)) <= 1;
            return sc >= 0.45 || ym;
          }).slice(0, 3)
        : [];
      for (const cand of cands) {
        const metaResp = await fetchJsonWithTimeout(`https://v3-cinemeta.strem.io/meta/${cinType}/${cand.id}.json`, 5000);
        const m = metaResp && metaResp.meta;
        if (isValidMovieMatch(cleanTitle, m, cand.l, ts)) {
          matched = m;
          break;
        }
      }
    }

    return matched;
  }

  async function findTvMazeTitle(cleanTitle, year) {
    const hits = await fetchJsonWithTimeout(
      `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(cleanTitle)}`, 4500
    );
    if (!Array.isArray(hits)) return null;
    return hits.map((hit) => hit.show).find((show) => {
      if (!show || !show.name) return false;
      const score = titleOverlapScore(cleanTitle, show.name);
      const releaseYear = String(show.premiered || "").slice(0, 4);
      const country = ((show.network || show.webChannel || {}).country || {}).name;
      return score >= 0.8 && (
        (year && releaseYear && Math.abs(Number(year) - Number(releaseYear)) <= 1) ||
        (!year && normText(country).includes("colombia"))
      );
    }) || null;
  }

  async function findWikipediaTitle(cleanTitle, isSeries) {
    const kind = isSeries ? /serie|telenovela|miniserie/i : /película|largometraje|cortometraje|documental/i;
    const matchesKind = (wiki) => wiki && wiki.type !== "disambiguation" && wiki.extract &&
      kind.test(`${wiki.description || ""} ${wiki.extract.slice(0, 220)}`);
    const exact = await fetchWikiSummary("es", cleanTitle);
    if (matchesKind(exact) && normText(exact.title.replace(/\s*\([^)]*\)$/, "")) === normText(cleanTitle)) {
      return exact;
    }
    const query = encodeURIComponent(`${cleanTitle} ${isSeries ? "serie de televisión" : "película"}`);
    const result = await fetchJsonWithTimeout(
      `https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=${query}&srlimit=4&format=json&origin=*`, 4500
    );
    const hits = result && result.query && result.query.search || [];
    const title = normText(cleanTitle);
    const candidates = hits.filter((hit) => {
      const name = normText(hit.title.replace(/\s*\([^)]*\)$/, ""));
      return name === title;
    });
    const summaries = await Promise.all(candidates.map((hit) =>
      fetchWikiSummary("es", hit.title)
    ));
    return summaries.find(matchesKind) || null;
  }

  function fetchWikiSummary(language, title) {
    const slug = encodeURIComponent(title.trim().replace(/\s+/g, "_"));
    return fetchJsonWithTimeout(`https://${language}.wikipedia.org/api/rest_v1/page/summary/${slug}`, 4500);
  }

  async function getWikipediaArticle(title) {
    const query = new URLSearchParams({
      action: "parse", page: title, prop: "text|revid", redirects: "1",
      disableeditsection: "1", format: "json", formatversion: "2", origin: "*"
    });
    const data = await fetchJsonWithTimeout(`https://es.wikipedia.org/w/api.php?${query}`, 8000);
    const parsed = data && data.parse;
    if (!parsed || !parsed.text) return null;

    // Keep the source offscreen and extract only plain text. The reader creates its own markup.
    const template = document.createElement("template");
    template.innerHTML = parsed.text;
    const root = template.content.querySelector(".mw-parser-output") || template.content;
    root.querySelectorAll("figure, .thumb, .infobox, .navbox, .vertical-navbox, .metadata, .hatnote, .ambox, .toc, .mw-editsection, .reference, .reflist, [hidden], style").forEach((el) => el.remove());
    const sections = [{ heading: "Introducción", blocks: [] }];
    const excluded = /^(véase también|referencias|notas|enlaces externos|bibliografía|fuentes)$/i;
    const cleanText = (el) => el.textContent.replace(/\s+/g, " ").trim();
    let skipLevel = 0;
    for (const el of root.querySelectorAll("h2, h3, h4, h5, h6, p, ul, ol, table")) {
      if (el.parentElement && el.parentElement.closest("p, ul, ol, table")) continue;
      const text = cleanText(el);
      if (!text) continue;
      const level = /^H[2-6]$/.test(el.tagName) ? Number(el.tagName[1]) : 0;
      if (level) {
        if (skipLevel && level > skipLevel) continue;
        skipLevel = excluded.test(text) ? level : 0;
        if (!skipLevel) sections.push({ heading: text, blocks: [] });
        continue;
      }
      if (skipLevel) continue;
      const { blocks } = sections[sections.length - 1];
      if (el.tagName === "P") blocks.push({ text });
      else if (el.tagName !== "TABLE") {
        const items = Array.from(el.children).filter((li) => li.tagName === "LI").map(cleanText).filter(Boolean);
        if (items.length) blocks.push({ items, ordered: el.tagName === "OL" });
      } else if (el.classList.contains("wikitable")) {
        const rows = Array.from(el.rows).map((row) => Array.from(row.cells).map(cleanText));
        if (rows.length && rows.every((row) => row.length <= 6)) {
          blocks.push({ rows, header: Array.from(el.rows[0].cells).every((cell) => cell.tagName === "TH") });
        }
      }
    }
    return {
      sections: sections.filter((section) => section.blocks.length),
      url: parsed.revid ? `https://es.wikipedia.org/wiki/Especial:Enlace_permanente/${Number(parsed.revid)}`
        : wikipediaArticleUrl(parsed.title || title)
    };
  }

  function wikipediaArticleUrl(title) {
    return `https://es.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, "_"))}`;
  }

  async function getRottenTomatoes(imdbId, wikidataId, isSeries) {
    const prefix = isSeries ? "tv/" : "m/";
    let entityId = /^Q\d+$/.test(wikidataId) ? wikidataId : "";
    if (/^tt\d+$/.test(imdbId)) {
      const query = encodeURIComponent(`haswbstatement:P345=${imdbId}`);
      const search = await fetchJsonWithTimeout(
        `https://www.wikidata.org/w/api.php?action=query&list=search&srsearch=${query}&srnamespace=0&format=json&origin=*`, 4500
      );
      const hit = search && search.query && (search.query.search || [])[0];
      entityId = hit && /^Q\d+$/.test(hit.title) ? hit.title : entityId;
    }
    if (!entityId) return null;
    const result = await fetchJsonWithTimeout(
      `https://www.wikidata.org/wiki/Special:EntityData/${entityId}.json`, 4500
    );
    const claims = result && result.entities && result.entities[entityId] && result.entities[entityId].claims;
    if (!claims) return null;
    const statementValue = (statement) => statement.mainsnak && statement.mainsnak.datavalue && statement.mainsnak.datavalue.value;
    if (imdbId && !(claims.P345 || []).some((statement) => statementValue(statement) === imdbId)) return null;
    const id = (claims.P1258 || []).filter((statement) => statement.rank !== "deprecated").map(statementValue)
      .find((value) => typeof value === "string" && value.startsWith(prefix) && /^(m|tv)\/[a-z0-9_]+$/.test(value));
    if (!id) return null;
    const scores = await fetchJsonWithTimeout(
      `${METADATA_PROXY}/proxy/rotten-tomatoes?id=${encodeURIComponent(id)}`, 6500
    );
    return {
      label: "Rotten Tomatoes",
      summary: scores && scores.description || "",
      fields: [
        ["Tomatometer · Crítica", scores && scores.critics],
        ["Popcornmeter · Público", scores && scores.audience],
        ["Página", `https://www.rottentomatoes.com/${id}`]
      ]
    };
  }

  async function _fetchExternalMetadata(item, cacheKey) {
    const ts = item.techSheet || { directors: [], cast: [], writers: [], producers: [], year: "", country: "", runtime: "", genres: [] };
    const isSeries = !item.isUnitary && Array.isArray(item.seasons) && item.seasons.length > 0;
    const cinType = isSeries ? "series" : "movie";
    const cleanTitle = item.title.split(":")[0].replace(/[¡!¿?]/g, "").trim();
    const [matched, tvMazeShow, wiki] = await Promise.all([
      findImdbTitle(cleanTitle, cinType, ts),
      isSeries ? findTvMazeTitle(cleanTitle, ts.year) : null,
      findWikipediaTitle(cleanTitle, isSeries)
    ]);

    const unique = (arr) => Array.from(new Set(arr.filter(Boolean)));
    const candidateId = matched && (matched.imdb_id || matched.id);
    const imdbId = /^tt\d+$/.test(candidateId) ? candidateId : "";
    const imdbRating = matched && matched.imdbRating && String(matched.imdbRating) !== "0" ? String(matched.imdbRating) : "";
    const matchedCast = matched && Array.isArray(matched.cast) ? matched.cast : [];
    const cleanedTsCast = splitMergedCastNames(ts.cast, matchedCast);
    const imdbYear = matched && String(matched.year || matched.releaseInfo || "") || "";
    const tmRating = tvMazeShow && tvMazeShow.rating && tvMazeShow.rating.average;
    const tmCountry = tvMazeShow && (((tvMazeShow.network || tvMazeShow.webChannel || {}).country || {}).name || "");
    const tmGenres = tvMazeShow && tvMazeShow.genres || [];
    const sources = [];
    if (matched) sources.push({
      label: "IMDb",
      summary: stripHtml(matched.description),
      fields: [
        ["Calificación", imdbRating && `${imdbRating} / 10`], ["Año", imdbYear],
        ["Duración", matched.runtime], ["País", matched.country], ["Géneros", matched.genres],
        ["Dirección", matched.director], ["Guion", matched.writer], ["Reparto", matchedCast],
        ["Premios", matched.awards]
      ]
    });
    if (tvMazeShow) sources.push({
      label: "TVMaze",
      summary: stripHtml(tvMazeShow.summary),
      fields: [
        ["Calificación", tmRating && `${tmRating} / 10`], ["Estreno", tvMazeShow.premiered],
        ["Idioma", tvMazeShow.language], ["País", tmCountry], ["Géneros", tmGenres],
        ["Canal", (tvMazeShow.network || tvMazeShow.webChannel || {}).name], ["Estado", tvMazeShow.status]
      ]
    });
    if (wiki) sources.push({
      label: "Wikipedia",
      summary: stripHtml(wiki.extract),
      articleTitle: wiki.title,
      url: wikipediaArticleUrl(wiki.title),
      fields: [["Descripción", wiki.description], ["Artículo", wiki.title]]
    });
    const wikiYear = wiki && String(wiki.description || "").match(/\b(?:de|del|en|entre)\s+((?:19|20)\d{2})\b/i);
    const merged = {
      imdbId,
      imdbRating,
      year: ts.year || imdbYear.slice(0, 4) || (tvMazeShow && String(tvMazeShow.premiered || "").slice(0, 4))
        || (wikiYear && wikiYear[1]) || "",
      runtime: ts.runtime || (matched && matched.runtime) || "",
      country: ts.country || (matched && matched.country) || tmCountry || "",
      genres: unique([].concat(ts.genres, (matched && matched.genres) || [], tmGenres)),
      awards: matched && matched.awards || "",
      directors: unique([].concat(ts.directors, (matched && matched.director) || [])),
      writers: unique([].concat(ts.writers, (matched && matched.writer) || [])),
      producers: unique(ts.producers),
      castNames: unique([].concat(cleanedTsCast, matchedCast)),
      wikiSummary: wiki && stripHtml(wiki.extract) || "",
      sourceDetails: sources,
      wikidataId: wiki && wiki.wikibase_item || ""
    };
    writeExtCache(cacheKey, merged);
    return merged;
  }

  function makeInitials(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function shrinkAmazonImg(url) {
    if (!url) return "";
    return url.replace(/\._V1_\.jpg$/i, "._V1_UX240_.jpg");
  }

  function pickBestNameMatch(list, getLabel, targetName) {
    if (!Array.isArray(list) || !list.length) return null;
    const tNorm = normText(targetName);
    const tWords = tNorm.split(" ").filter((w) => w.length >= 2);
    for (const item of list) {
      const ln = normText(getLabel(item) || "");
      if (ln && ln === tNorm) return item;
    }
    for (const item of list) {
      const ln = normText(getLabel(item) || "");
      if (!ln) continue;
      if (tWords.length >= 2 && tWords.every((w) => ln.includes(w))) return item;
    }
    return null;
  }

  function isPersonSummary(summary, name) {
    if (!summary || summary.type === "disambiguation" || !summary.extract) return false;
    const title = normText(String(summary.title || "").replace(/\s*\([^)]*\)$/, ""));
    return title === normText(name) &&
      /actor|actress|actriz|cine|film|director|televisi|guion|screenwrit|performer|product|musician/i.test(
        `${summary.description || ""} ${summary.extract.slice(0, 320)}`
      );
  }

  function formatLifeSpan(birth, death) {
    const by = birth ? String(birth).replace(/^\+/, "").slice(0, 4) : "";
    const dy = death ? String(death).replace(/^\+/, "").slice(0, 4) : "";
    if (by && /^\d{4}$/.test(by) && dy && /^\d{4}$/.test(dy)) return `${by}–${dy}`;
    if (by && /^\d{4}$/.test(by)) return `n. ${by}`;
    if (dy && /^\d{4}$/.test(dy)) return `f. ${dy}`;
    return "";
  }

  function enrichPerson(name, role) {
    const ck = "p4_" + normText(name).replace(/\s+/g, "_").slice(0, 48);
    const cached = readExtCache(ck, PERSON_TTL_MS);
    if (cached) return Promise.resolve(Object.assign({}, cached, { role }));
    if (extInFlight.has(ck)) {
      return extInFlight.get(ck).then((res) => Object.assign({}, res, { role }));
    }
    const p = _fetchEnrichPerson(name, role, ck).finally(() => extInFlight.delete(ck));
    extInFlight.set(ck, p);
    return p;
  }

  async function _fetchEnrichPerson(name, role, ck) {

    const out = {
      name,
      role,
      photoUrl: "",
      bio: "",
      fullBio: "",
      knownFor: "",
      source: "",
      sourceDetails: [],
      initials: makeInitials(name)
    };
    const sourcesUsed = [];
    const addSrc = (s) => {
      if (s && !sourcesUsed.includes(s)) sourcesUsed.push(s);
    };

    const wikiSlug = encodeURIComponent(name.trim().replace(/\s+/g, "_"));

    // Stage 1: parallel fast lookups (IMDb Suggest, Wikipedia ES exact, TVMaze People)
    const [imdbRes, wikiEsRes, tmRes] = await Promise.all([
      fetchJsonWithTimeout(`${METADATA_PROXY}/proxy/imdb-suggest?q=${encodeURIComponent(name)}`, 4500),
      fetchJsonWithTimeout(`https://es.wikipedia.org/api/rest_v1/page/summary/${wikiSlug}`, 4500),
      fetchJsonWithTimeout(`https://api.tvmaze.com/search/people?q=${encodeURIComponent(name)}`, 4500)
    ]);

    if (imdbRes && Array.isArray(imdbRes.d)) {
      const nmList = imdbRes.d.filter((x) => x && String(x.id || "").startsWith("nm"));
      const person = pickBestNameMatch(nmList, (x) => x.l, name);
      if (person) {
        if (person.i && person.i.imageUrl) {
          out.photoUrl = safeMediaUrl(shrinkAmazonImg(person.i.imageUrl));
        }
        if (person.s) {
          out.knownFor = stripHtml(person.s);
        }
        addSrc("IMDb");
        out.sourceDetails.push({ label: "IMDb", fields: [
          ["Conocido por", out.knownFor], ["Profesión", person.q], ["Identificador", person.id]
        ] });
      }
    }

    if (isPersonSummary(wikiEsRes, name)) {
      if (wikiEsRes.description && !/desambiguación/i.test(wikiEsRes.description)) {
        out.bio = stripHtml(wikiEsRes.description);
      } else if (wikiEsRes.extract) {
        out.bio = stripHtml(wikiEsRes.extract).slice(0, 90);
      }
      if (wikiEsRes.extract) {
        out.fullBio = stripHtml(wikiEsRes.extract);
      }
      if (!out.photoUrl && wikiEsRes.thumbnail && wikiEsRes.thumbnail.source) {
        out.photoUrl = safeMediaUrl(wikiEsRes.thumbnail.source);
      }
      addSrc("Wikipedia");
      out.sourceDetails.push({ label: "Wikipedia", summary: out.fullBio, fields: [["Descripción", out.bio]] });
    }

    let tvmazePerson = null;
    let lifeSpan = "";
    let countryName = "";
    if (Array.isArray(tmRes)) {
      const peopleList = tmRes.map((x) => x && x.person).filter(Boolean);
      const tmPerson = pickBestNameMatch(peopleList, (p) => p.name, name);
      if (tmPerson) {
        tvmazePerson = tmPerson;
        if (!out.photoUrl && tmPerson.image) {
          out.photoUrl = safeMediaUrl(tmPerson.image.medium || tmPerson.image.original || "");
        }
        if (!lifeSpan) lifeSpan = formatLifeSpan(tmPerson.birthday, tmPerson.deathday);
        if (tmPerson.country && tmPerson.country.name) countryName = tmPerson.country.name;
        addSrc("TVMaze");
      }
    }

    // Stage 2: conditional fallbacks only when bio or photo is still missing
    if (!out.fullBio) {
      const ws = await fetchJsonWithTimeout(
        `https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name + " actor OR actriz OR director OR cine")}&srlimit=3&format=json&origin=*`,
        4200
      );
      const hits = (ws && ws.query && Array.isArray(ws.query.search)) ? ws.query.search : [];
      const tNorm = normText(name);
      const hit = hits.find((h) => {
        const hn = normText((h && h.title) || "");
        return hn === tNorm || hn.startsWith(tNorm + " ");
      });
      if (hit && hit.title) {
        const slug = encodeURIComponent(hit.title.trim().replace(/\s+/g, "_"));
        const sum = await fetchJsonWithTimeout(`https://es.wikipedia.org/api/rest_v1/page/summary/${slug}`, 4200);
        if (isPersonSummary(sum, name)) {
          out.fullBio = stripHtml(sum.extract);
          if (!out.bio && sum.description && !/desambiguación/i.test(sum.description)) {
            out.bio = stripHtml(sum.description);
          }
          if (!out.photoUrl && sum.thumbnail && sum.thumbnail.source) {
            out.photoUrl = safeMediaUrl(sum.thumbnail.source);
          }
          addSrc("Wikipedia");
          out.sourceDetails.push({ label: "Wikipedia", summary: out.fullBio, fields: [["Descripción", out.bio]] });
        }
      }
    }

    let wdDesc = "";
    let enWikiTitle = "";
    if (!out.fullBio || !out.photoUrl) {
      const wdSearch = await fetchJsonWithTimeout(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(name)}&language=es&limit=4&format=json&origin=*`,
        4200
      );
      const wdHits = (wdSearch && Array.isArray(wdSearch.search)) ? wdSearch.search : [];
      const artistRe = /actor|actriz|director|cine|televisi|m[uú]sic|guion|product|colomb/i;
      const tNorm = normText(name);
      const candidates = wdHits.filter((x) => x && x.id && (normText(x.label || "") === tNorm || normText(x.label || "").includes(tNorm)));
      const bestWd = candidates.find((x) => artistRe.test(String(x.description || ""))) || candidates[0] || null;
      if (bestWd && bestWd.id) {
        const wdData = await fetchJsonWithTimeout(
          `https://www.wikidata.org/wiki/Special:EntityData/${encodeURIComponent(bestWd.id)}.json`,
          4200
        );
        const ent = wdData && wdData.entities && wdData.entities[bestWd.id];
        if (ent) {
          const descs = ent.descriptions || {};
          wdDesc = (descs.es && descs.es.value) || (descs.en && descs.en.value) || "";
          const claims = ent.claims || {};
          if (!lifeSpan) {
            const p569 = claims.P569 && claims.P569[0] && claims.P569[0].mainsnak && claims.P569[0].mainsnak.datavalue && claims.P569[0].mainsnak.datavalue.value && claims.P569[0].mainsnak.datavalue.value.time;
            const p570 = claims.P570 && claims.P570[0] && claims.P570[0].mainsnak && claims.P570[0].mainsnak.datavalue && claims.P570[0].mainsnak.datavalue.value && claims.P570[0].mainsnak.datavalue.value.time;
            lifeSpan = formatLifeSpan(p569, p570);
          }
          if (!out.photoUrl && claims.P18 && claims.P18[0] && claims.P18[0].mainsnak && claims.P18[0].mainsnak.datavalue) {
            const fileName = claims.P18[0].mainsnak.datavalue.value;
            if (fileName) {
              out.photoUrl = safeMediaUrl(`https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(fileName)}?width=320`);
            }
          }
          const sl = ent.sitelinks || {};
          if (sl.enwiki && sl.enwiki.title) enWikiTitle = sl.enwiki.title;
          if (wdDesc || lifeSpan || claims.P18) {
            addSrc("Wikidata");
            out.sourceDetails.push({ label: "Wikidata", fields: [
              ["Descripción", wdDesc], ["Fechas", lifeSpan], ["Identificador", bestWd.id]
            ] });
          }
        }
      }
    }

    if (!out.fullBio) {
      const enSlug = enWikiTitle ? encodeURIComponent(enWikiTitle.trim().replace(/\s+/g, "_")) : wikiSlug;
      const enSum = await fetchJsonWithTimeout(`https://en.wikipedia.org/api/rest_v1/page/summary/${enSlug}`, 4200);
      if (isPersonSummary(enSum, name)) {
        out.fullBio = stripHtml(enSum.extract);
        if (!out.bio && enSum.description) out.bio = stripHtml(enSum.description);
        if (!out.photoUrl && enSum.thumbnail && enSum.thumbnail.source) {
          out.photoUrl = safeMediaUrl(enSum.thumbnail.source);
        }
        addSrc("Wikipedia (EN)");
        out.sourceDetails.push({ label: "Wikipedia (EN)", summary: out.fullBio });
      }
    }

    let creditTitles = [];
    if (tvmazePerson && tvmazePerson.id) {
      const cc = await fetchJsonWithTimeout(
        `https://api.tvmaze.com/people/${tvmazePerson.id}/castcredits?embed=show`,
        4000
      );
      if (Array.isArray(cc)) {
        creditTitles = Array.from(new Set(
          cc.map((x) => x && x._embedded && x._embedded.show && x._embedded.show.name).filter(Boolean)
        ));
      }
      out.sourceDetails.push({ label: "TVMaze", fields: [
        ["Nacimiento", tvmazePerson.birthday], ["Fallecimiento", tvmazePerson.deathday],
        ["País", countryName], ["Créditos", creditTitles]
      ] });
    }

    // Compose rich Spanish fallback bio if still missing or very short
    if (!out.bio) {
      out.bio = wdDesc || out.knownFor || (countryName ? `${role} · ${countryName}` : "");
    }
    if (!out.fullBio || out.fullBio.length < 60) {
      const parts = [];
      const baseDesc = wdDesc || out.bio || (role === "Dirección" ? "Dirección" : "Intérprete");
      const capDesc = baseDesc.charAt(0).toUpperCase() + baseDesc.slice(1);
      parts.push(capDesc + (lifeSpan ? ` (${lifeSpan})` : "") + (countryName && !baseDesc.toLowerCase().includes(countryName.toLowerCase()) ? ` — ${countryName}` : "") + ".");
      if (creditTitles.length) {
        parts.push(`También participó en: ${creditTitles.join(", ")}.`);
      } else if (out.knownFor && !capDesc.toLowerCase().includes(out.knownFor.toLowerCase())) {
        parts.push(`Reconocido por: ${out.knownFor}.`);
      }
      out.fullBio = parts.join(" ");
    }

    out.source = sourcesUsed.join(" · ");
    writeExtCache(ck, out);
    return out;
  }

  async function enrichCastAndCrew(directors, castNames) {
    const people = [];
    const seen = new Set();
    const push = (n, role) => {
      const k = normText(n);
      if (!k || seen.has(k)) return;
      seen.add(k);
      people.push({ name: n, role });
    };
    (directors || []).slice(0, 2).forEach((n) => push(n, "Dirección"));
    (castNames || []).slice(0, 8).forEach((n) => push(n, "Elenco"));
    if (!people.length) return [];

    return mapWithConcurrency(people, 3, (p) => enrichPerson(p.name, p.role));
  }

  async function getEpisodeAssetId(videoNodeId, sourceCms) {
    const cmsBase = sourceCms || getActiveCmsBaseUrl();
    if (!cmsBase) return "";
    const data = await fetchJson(
      `${cmsBase}/api/v1/node/video/${encodeURIComponent(videoNodeId)}`,
      sourceCms ? `vid_${sourceCms}_${videoNodeId}` : cacheKeyForProvider(`vid_${videoNodeId}`)
    );
    const aid = data && data.video && data.video.assetid;
    return aid && String(aid) !== "null" ? String(aid).trim() : "";
  }

  async function getPreviewSource(card, opts) {
    if (!card || card.mediaType === "audio") return null;
    const preferAudio = !(opts && opts.preferAudio === false);
    const preferTrailer = Boolean(opts && opts.preferTrailer);
    const promotionalOnly = Boolean(opts?.promotionalOnly);
    if (!preferTrailer && !preferAudio && card.previewVideoUrl) {
      return {
        type: "mp4",
        url: card.previewVideoUrl,
        hasAudio: false,
        backdropUrl: card.backdropUrl || card.posterUrl || "",
        synopsis: card.synopsis || "",
        rating: card.rating || "",
        duration: card.duration || ""
      };
    }
    try {
      const detail = Array.isArray(card.seasons) ? card : await getProductionDetail(card.id || card.slug, card);
      const fallbackMp4Url = detail.previewVideoUrl || card.previewVideoUrl || "";
      if (detail.previewVideoUrl) {
        card.previewVideoUrl = detail.previewVideoUrl;
      }
      let hlsBase = detail.baseUrlHls || resolveBaseUrlHls();
      if (!hlsBase && getActiveCmsBaseUrl()) {
        const cfg = await getConfig().catch(() => null);
        hlsBase = (cfg && cfg.baseUrlHls) || resolveBaseUrlHls();
      }
      const backdropUrl = detail.backdropUrl || card.backdropUrl || "";
      const synopsis = detail.synopsis || "";
      const rating = detail.rating || "";
      const duration = detail.duration || "";

      if (detail.streamUrl && !promotionalOnly) {
        return {
          type: /\.m3u8(\?|$)/i.test(detail.streamUrl) ? "hls" : "mp4",
          url: safeMediaUrl(detail.streamUrl),
          startSeconds: 0,
          maxSeconds: 20,
          hasAudio: true,
          backdropUrl,
          synopsis,
          rating,
          duration
        };
      }
      if (detail.trailerAssetId && hlsBase) {
        return {
          type: "hls",
          url: safeMediaUrl(hlsBase.replace("[node:field_asset_id]", detail.trailerAssetId)),
          startSeconds: 0,
          maxSeconds: 25,
          isTrailer: true,
          hasAudio: true,
          fallbackMp4Url,
          backdropUrl,
          synopsis,
          rating,
          duration
        };
      }
      if (!promotionalOnly && detail.videoAssetId && hlsBase) {
        return {
          type: "hls",
          url: safeMediaUrl(hlsBase.replace("[node:field_asset_id]", detail.videoAssetId)),
          startSeconds: 30,
          maxSeconds: 20,
          hasAudio: true,
          fallbackMp4Url,
          backdropUrl,
          synopsis,
          rating,
          duration
        };
      }
      if (
        !promotionalOnly && detail.seasons &&
        detail.seasons.length &&
        detail.seasons[0].episodes &&
        detail.seasons[0].episodes.length
      ) {
        try {
          const epAid = await getEpisodeAssetId(detail.seasons[0].episodes[0].videoNodeId);
          if (epAid && hlsBase) {
            return {
              type: "hls",
              url: safeMediaUrl(hlsBase.replace("[node:field_asset_id]", epAid)),
              startSeconds: 30,
              maxSeconds: 20,
              hasAudio: true,
              fallbackMp4Url,
              backdropUrl,
              synopsis,
              rating,
              duration
            };
          }
        } catch (_) {}
      }
      if (fallbackMp4Url) {
        return {
          type: "mp4",
          url: fallbackMp4Url,
          hasAudio: false,
          backdropUrl,
          synopsis,
          rating,
          duration
        };
      }
    } catch (_) {
      if (card.previewVideoUrl) {
        return {
          type: "mp4",
          url: card.previewVideoUrl,
          hasAudio: false,
          backdropUrl: card.backdropUrl || card.posterUrl || "",
          synopsis: card.synopsis || "",
          rating: card.rating || "",
          duration: card.duration || ""
        };
      }
    }
    return null;
  }

  window.RTVC_API = {
    getConfig,
    getHome,
    getKidsHome,
    getHomeCachedSync,
    getCategory,
    getLiveChannels,
    search,
    getProductionDetail,
    getEpisodeAssetId,
    getPreviewSource,
    getExternalMetadata,
    getRankings,
    syncTitleReaction,
    getWikipediaArticle,
    enrichCastAndCrew,
    enrichPerson,
    getRottenTomatoes,
    clearCache,
    safeMediaUrl,
    getBaseUrlHls: resolveBaseUrlHls,
    getProviderState: readProviderState,
    saveProviderState,
    getActiveProvider,
    setActiveProvider,
    addProvider,
    removeProvider,
    createDemoProvider,
    probeProvider,
    decodeAddonConfig,
    parseOpenRtvUri,
    getActiveCmsBaseUrl
  };
})();
