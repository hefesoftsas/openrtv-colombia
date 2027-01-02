import { createServer as createHttpServer } from 'node:http';
import { createSecureServer } from 'node:http2';
import { createHash } from 'node:crypto';
import { brotliCompress, gzip, constants } from 'node:zlib';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCatalog, titleId, escapeHtml } from './catalog-server.mjs';

const configEnv = (name) => process.env['OPENRTV_' + name] ?? process.env['RTVC_' + name];
const envFile = configEnv('WEB_ENV_FILE') ?? fileURLToPath(new URL('.env', import.meta.url));
if (envFile) {
  try {
    process.loadEnvFile(envFile);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function httpsOrigin(value, name) {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error(name + ' debe ser un origen HTTPS sin ruta.');
  }
  return url.origin;
}

const [, , command, exportDirectory] = process.argv;
const exportPages = command === '--export-pages';
const pagesOrigin = configEnv('WEB_PAGES_ORIGIN');
const allowedOrigin = pagesOrigin ? httpsOrigin(pagesOrigin, 'OPENRTV_WEB_PAGES_ORIGIN') : '';
const basePath = exportPages ? configEnv('WEB_PAGES_PATH') : '/';
if (exportPages && (!exportDirectory || !/^\/(?:[a-z0-9._-]+\/)+$/i.test(basePath || '') ||
    basePath.split('/').some((segment) => segment === '.' || segment === '..'))) {
  throw new Error('Indica el directorio de salida y OPENRTV_WEB_PAGES_PATH, por ejemplo /openrtv-colombia/app/.');
}
const backendOrigin = exportPages ? httpsOrigin(configEnv('WEB_BACKEND_ORIGIN'), 'OPENRTV_WEB_BACKEND_ORIGIN') : '';
const assetPath = (path) => basePath + path.slice(1);

const types = {
  html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png',
  svg: 'image/svg+xml', txt: 'text/plain', webmanifest: 'application/manifest+json'
};
const compressedFiles = ['/styles.css', '/app.js', '/hls.light.min.js', '/altcha.js'];
const publicFiles = [
  '/assets/openrtv-icon.svg', '/manifest.webmanifest',
  '/icons/openrtv-192.png', '/icons/openrtv-512.png', '/icons/openrtv-maskable.png',
  '/licenses/hls.js.txt', '/licenses/altcha.txt'
];
const brotli = promisify(brotliCompress);
const gz = promisify(gzip);
const fingerprint = (content) => createHash('sha256').update(content).digest('hex').slice(0, 16);
const builtFile = (file) => readFile(new URL('./build/' + file, import.meta.url)).catch((error) => {
  if (error.code === 'ENOENT') throw new Error('Falta la compilación web. Ejecuta bun run build en web/.', { cause: error });
  throw error;
});
const assetRecord = (raw, type, br, gzip) => {
  const version = fingerprint(raw);
  return { raw, br, gzip, type, version, etag: 'W/"' + version + '"' };
};

async function prepare(content, type) {
  const raw = Buffer.from(content);
  const [br, gzip] = raw.length > 1024 && !type.startsWith('image/') ? await Promise.all([
    brotli(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }),
    gz(raw, { level: 6 })
  ]) : [];
  return assetRecord(raw, type, br, gzip);
}

const assets = new Map(await Promise.all([...compressedFiles, ...publicFiles].map(async (path) => {
  const file = path.slice(1);
  const [raw, br, gzip] = await Promise.all([
    builtFile(file),
    ...(compressedFiles.includes(path) ? [builtFile(file + '.br'), builtFile(file + '.gz')] : [])
  ]);
  return [path, assetRecord(raw, types[file.split('.').pop()], br, gzip)];
})));
const versioned = (path) => path + '?v=' + assets.get(path).version;
const scripts = [
  '  <!-- app-config -->',
  '  <script defer src="' + assetPath(versioned('/app.js')) + '"></script>'
];
const bell = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path data-news-bell-on hidden d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/><path data-news-bell-off d="M3 3l18 18M9 3.8A6 6 0 0 1 18 9v3.5M6 7.5V13l-2 4h13m-7 4h4"/></svg>';
if (exportPages) {
  const settings = { basePath, backendOrigin,
    watchPartyOrigin: configEnv('WATCH_PARTY_URL') || backendOrigin || 'https://openrtv.cloud.hefesoft.com',
    hls: assetPath(versioned('/hls.light.min.js')),
    altcha: assetPath(versioned('/altcha.js')) };
  scripts.splice(0, 1,
    '  <script>window.RTVC_WEB_CONFIG=' + JSON.stringify(settings).replaceAll('<', '\\u003c') + ';</script>',
    '  <script defer crossorigin="anonymous" src="' + backendOrigin + '/config.js" ' +
    'onerror="window.RTVC_WEB_CONFIG.offline=true"></script>');
}
const page = (await builtFile('index.html')).toString()
  .replace(', maximum-scale=1.0, user-scalable=no', '')
  .replace(' · Reproducción nativa', '')
  .replaceAll('src="assets/openrtv-icon.svg"', 'src="' + assetPath(versioned('/assets/openrtv-icon.svg')) + '"')
  .replace('Sin conexión · Solo descargas disponibles', exportPages ? 'Sin conexión · Puedes abrir Mi Lista' : 'Sin conexión')
  .replace('<link rel="stylesheet" href="styles.css" />', () =>
    '<!-- featured-preload --><style>' + assets.get('/styles.css').raw.toString().replaceAll('</style', '<\\/style') + '</style>')
  .replace('</head>', [
    '  <meta name="theme-color" content="#131313" />',
    '  <meta name="apple-mobile-web-app-capable" content="yes" />',
    '  <link rel="manifest" href="' + assetPath('/manifest.webmanifest') + '" />',
    '  <link rel="apple-touch-icon" href="' + assetPath('/icons/openrtv-192.png') + '" />',
    '  <link rel="icon" type="image/svg+xml" href="' + assetPath('/assets/openrtv-icon.svg') + '" />',
    '</head>'
  ].join('\n'))
  .replace('<div class="rail-footer">', '<div class="rail-footer">' +
    '<button class="rail-btn web-install" type="button" data-install-app hidden>Instalar Open RTV Colombia</button>' +
    '<button class="rail-btn web-news-button" type="button" data-news-notifications hidden>' +
    bell + '<span class="rail-label">Notificaciones</span></button>')
  .replace('<div class="topbar-actions">', '<div class="topbar-actions">' +
    '<button class="icon-btn web-install" type="button" data-install-app hidden aria-label="Instalar Open RTV Colombia" title="Instalar Open RTV Colombia">↓</button>' +
    '<button class="icon-btn web-news-button" type="button" data-news-notifications hidden aria-label="Notificaciones">' + bell + '</button>')
  .replace(/  <script src="api\.js"><\/script>\s*(?:<script src="watch-party\.js"><\/script>\s*)?<script src="app\.js"><\/script>/, scripts.join('\n'));

const shellFiles = [
  '/', versioned('/app.js'), '/assets/openrtv-icon.svg', versioned('/assets/openrtv-icon.svg'),
  '/manifest.webmanifest', '/icons/openrtv-192.png'
].map(assetPath);
const serviceWorker = await prepare((await builtFile('service-worker.js')).toString().replace(
  '"__OPENRTV_SW_CONFIG__"',
  JSON.stringify(JSON.stringify({ version: fingerprint(page + shellFiles.join('|')), files: shellFiles }))
), types.js);

function sendStatic(req, res, asset, cache, robots, status = 200) {
  const headers = {
    'Content-Type': asset.type + (asset.type.startsWith('image/') ? '' : '; charset=utf-8'),
    'Cache-Control': cache,
    'ETag': asset.etag,
    'X-Content-Type-Options': 'nosniff'
  };
  if (robots) headers['X-Robots-Tag'] = robots;
  if (asset.br) res.appendHeader('Vary', 'Accept-Encoding');
  if (req.headers['if-none-match']?.split(/,\s*/).includes(asset.etag)) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  const encodings = (req.headers['accept-encoding'] || '').split(',').map((value) => value.trim());
  const accepts = (encoding) => encodings.some((value) => {
    const [name, quality] = value.split(';');
    return name.trim() === encoding && (!quality || Number(quality.split('=')[1]) > 0);
  });
  let body = asset.raw;
  if (asset.br && accepts('br')) {
    body = asset.br;
    headers['Content-Encoding'] = 'br';
  } else if (asset.gzip && accepts('gzip')) {
    body = asset.gzip;
    headers['Content-Encoding'] = 'gzip';
  }
  headers['Content-Length'] = body.length;
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

const publicKey = configEnv('SUPABASE_PUBLISHABLE_KEY') || '';
const supabaseUrl = configEnv('SUPABASE_URL') || '';
if ((publicKey || supabaseUrl) &&
    (!/^sb_publishable_[\w-]+$/.test(publicKey) || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(supabaseUrl))) {
  throw new Error('Configura una URL de Supabase y su clave publicable.');
}
const desktop = configEnv('WEB_DESKTOP') === '1';
const watchPartyOrigin = configEnv('WATCH_PARTY_URL') || (desktop ? 'https://openrtv.cloud.hefesoft.com' : '');
const webCmsUrl = (process.env.OPENRTV_WEB_CMS_URL || '').replace(/\/+$/, '');
const webHlsTemplate = process.env.OPENRTV_WEB_HLS_TEMPLATE || '';
const webProviderName = process.env.OPENRTV_WEB_PROVIDER_NAME || 'Catálogo Web';
const config = {
  desktop,
  ...(watchPartyOrigin ? { watchPartyOrigin } : {}),
  ...(webCmsUrl ? {
    home: '/api/catalog/home',
    provider: {
      id: 'openrtv-web', type: 'drupal_vod', name: webProviderName, baseUrl: webCmsUrl,
      ...(webHlsTemplate ? { baseUrlHls: webHlsTemplate } : {})
    }
  } : {}),
  supabaseUrl: supabaseUrl.replace(/\/$/, ''), publicKey,
  hls: versioned('/hls.light.min.js'), altcha: versioned('/altcha.js')
};

const catalog = createCatalog();
const configuredOrigin = !desktop && configEnv('WEB_PUBLIC_ORIGIN');
const publicOrigin = configuredOrigin ? httpsOrigin(configuredOrigin, 'OPENRTV_WEB_PUBLIC_ORIGIN') : '';
const watchParty = !exportPages
  ? (await import('./build/watch-party-runtime.mjs')).createWatchPartyService({
      getPublicOrigin: () => publicOrigin || 'https://openrtv.cloud.hefesoft.com'
    })
  : null;
const mcp = !exportPages && publicOrigin && webCmsUrl
  ? (await import('./build/mcp-runtime.mjs')).createMcpService(publicOrigin, catalog) : null;
const assistantListings = mcp ? [
  ['Claude', 'MCP_CLAUDE_LISTING', /^https:\/\/claude\.ai\/directory\/connectors\/[^/]+\/?$/],
  ['ChatGPT', 'MCP_CHATGPT_LISTING', /^https:\/\/chatgpt\.com\/(?:plugins\/[^/]+|apps\/[^/]+(?:\/[^/]+)?)\/?$/],
  ['Gemini', 'MCP_GEMINI_LISTING', /^https:\/\/gemini\.google\.com\/(?!app\/?$)[^/].*$/]
].map(([name, setting, pattern]) => {
  const value = configEnv('WEB_' + setting)?.trim();
  const listing = value && URL.canParse(value) ? new URL(value) : null;
  const url = listing && !listing.username && !listing.password &&
    pattern.test(listing.origin + listing.pathname) ? listing.href : '';
  return { name, url };
}) : null;
const openAiChallenge = mcp && configEnv('WEB_OPENAI_APPS_CHALLENGE')?.trim();
const googleConnectedToken = mcp && configEnv('WEB_GOOGLE_CONNECTED_APPS_TOKEN')?.trim();
const mcpHost = mcp && new URL(publicOrigin).host;
const pushDirectory = configEnv('WEB_PUSH_DIRECTORY');
let notifications;
if (!exportPages && publicOrigin && webCmsUrl && pushDirectory) {
  try {
    const { createNotifications } = await import('./build/notifications-runtime.mjs');
    notifications = createNotifications({ directory: pushDirectory, origin: publicOrigin, catalog });
  } catch {
    console.error('No se pudo inicializar el almacenamiento de notificaciones.');
  }
}
const configuredLegacyOrigin = publicOrigin && configEnv('WEB_LEGACY_ORIGIN');
const legacyHost = configuredLegacyOrigin
  ? new URL(httpsOrigin(configuredLegacyOrigin, 'OPENRTV_WEB_LEGACY_ORIGIN')).host : '';
const googleVerification = !exportPages && publicOrigin && configEnv('WEB_GOOGLE_VERIFICATION');
if (googleVerification && !/^[\w-]{15,100}$/.test(googleVerification)) {
  throw new Error('OPENRTV_WEB_GOOGLE_VERIFICATION debe contener el valor de verificación de Search Console.');
}
const downloadPortal = 'https://hefesoftsas.github.io/openrtv-colombia/';
const homeTitle = 'Open RTV Colombia | Cine colombiano, series y TV en vivo';
const homeDescription = 'Explora películas colombianas, series, documentales, pódcast y TV en vivo en Open RTV Colombia, un reproductor libre para la web, móvil y TV.';
const directoryTitle = 'Catálogo de películas, series y documentales | Open RTV Colombia';
const directoryDescription = 'Consulta los títulos del catálogo de Open RTV Colombia y abre sus fichas con sinopsis y opciones de reproducción.';
const xml = (value) => escapeHtml(value).replaceAll('&#39;', '&apos;');
const snapshots = new WeakMap();
const homePages = new WeakMap();
const directoryPages = new WeakMap();
const inlineJson = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

function metaHtml(entry, directory = false) {
  const title = entry ? entry.title + ' | Open RTV Colombia' : directory ? directoryTitle : homeTitle;
  const description = (entry?.description || (directory ? directoryDescription : homeDescription)).slice(0, 180);
  const path = entry ? '/titulo/' + entry.id : directory ? '/catalogo' : '/';
  const canonical = publicOrigin ? new URL(path, publicOrigin).href : '';
  const info = [
    '<meta name="description" content="' + escapeHtml(description) + '">',
    '<meta property="og:title" content="' + escapeHtml(title) + '">',
    '<meta property="og:description" content="' + escapeHtml(description) + '">',
    '<meta property="og:type" content="website">',
    '<meta property="og:locale" content="es_CO">',
    '<meta property="og:site_name" content="Open RTV Colombia">'
  ];
  if (entry?.image) info.push('<meta property="og:image" content="' + escapeHtml(entry.image) + '">');
  if (canonical) info.push(
    '<link rel="canonical" href="' + escapeHtml(canonical) + '">',
    '<meta property="og:url" content="' + escapeHtml(canonical) + '">'
  );
  if (mcp && path === '/') info.push(
    '<link rel="alternate" type="text/plain" title="Guía para agentes de IA" href="/llms.txt">',
    '<link rel="alternate" type="application/mcp-server-card+json" title="Ficha MCP" href="/mcp/server-card">'
  );
  if (googleVerification && path === '/') {
    info.push('<meta name="google-site-verification" content="' + googleVerification + '">');
  }
  if (canonical) {
    const data = entry ? {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Open RTV Colombia', item: new URL('/', publicOrigin).href },
        { '@type': 'ListItem', position: 2, name: 'Catálogo', item: new URL('/catalogo', publicOrigin).href },
        { '@type': 'ListItem', position: 3, name: entry.title, item: canonical }
      ]
    } : directory ? {
      '@type': 'CollectionPage', name: 'Catálogo de Open RTV Colombia', url: canonical, inLanguage: 'es-CO'
    } : {
      '@type': 'WebSite', name: 'Open RTV Colombia', alternateName: 'OpenRTV', url: canonical, inLanguage: 'es-CO'
    };
    info.push('<script type="application/ld+json">' + inlineJson({ '@context': 'https://schema.org', ...data }) + '</script>');
  }
  return { title, tags: info.join('\n') };
}

function titleLinks(items) {
  return items.map((item) =>
    '<li><a href="/titulo/' + item.id + '">' + escapeHtml(item.title) + '</a></li>'
  );
}

function catalogLinks(snapshot) {
  if (!snapshot?.items.size) return '';
  const links = titleLinks([...snapshot.items.values()].slice(0, 16));
  return '<section class="page-shell"><h2>Cine y televisión en Open RTV Colombia</h2><p>' +
    homeDescription + '</p><ul class="web-catalog-links">' + links.join('') +
    '</ul><p class="web-site-links"><a href="/catalogo">Ver el catálogo de títulos</a> · <a href="' +
    downloadPortal + '">Descargar Open RTV Colombia</a></p></section>';
}

function getDirectoryPage(snapshot) {
  if (directoryPages.has(snapshot)) return directoryPages.get(snapshot);
  const { title, tags } = metaHtml(null, true);
  const ordered = [...snapshot.items.values()].sort((first, second) => first.title.localeCompare(second.title, 'es-CO'));
  const content = '<nav aria-label="Navegación">' +
    '<a href="/">Inicio</a> · <a href="' + downloadPortal + '">Descargas</a></nav>' +
    '<h1>Catálogo de Open RTV Colombia</h1><p>' + directoryDescription + '</p>' +
    '<ul class="web-catalog-links">' + titleLinks(ordered).join('') + '</ul>';
  const document = renderPublicPage(title, tags, content);
  directoryPages.set(snapshot, document);
  return document;
}

function renderPublicPage(title, tags, content) {
  return prepare('<!doctype html><html lang="es-CO"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>' + escapeHtml(title) + '</title>' +
    tags + '<link rel="icon" href="/assets/openrtv-icon.svg"><link rel="stylesheet" href="' +
    versioned('/styles.css') + '"></head><body><main class="web-catalog-directory">' + content + '</main></body></html>',
    types.html);
}

const agentGuide = mcp && renderPublicPage('Servidor MCP para agentes | Open RTV Colombia',
  '<meta name="description" content="Conecta un cliente MCP a Open RTV Colombia para buscar títulos públicos y consultar fichas citables.">' +
  '<link rel="canonical" href="' + publicOrigin + '/agentes">',
  '<nav aria-label="Navegación"><a href="/">Inicio</a> · <a href="/catalogo">Catálogo</a></nav>' +
  '<h1>Open RTV Colombia para agentes de IA</h1>' +
  '<p>Conecta tu cliente MCP mediante Streamable HTTP. El catálogo es público y las consultas son de solo lectura.</p>' +
  '<p>Dirección del servidor: <code>' + mcp.endpoint + '</code></p>' +
  '<h2>Herramientas disponibles</h2><dl>' +
  '<dt><code>search</code></dt><dd>Busca títulos por nombre o palabras clave de la sinopsis. ' +
  'Envía <code>{"query":"Los Puros Criollos"}</code>.</dd>' +
  '<dt><code>fetch</code></dt><dd>Obtén la sinopsis y el enlace de la ficha. ' +
  'Envía en <code>id</code> el identificador devuelto por la búsqueda.</dd></dl>' +
  '<h2>Descubrimiento automático</h2><ul class="web-catalog-links">' +
  '<li><a href="/.well-known/ai-catalog.json">Catálogo para agentes (JSON)</a></li>' +
  '<li><a href="/mcp/server-card">Ficha del servidor MCP</a></li>' +
  '<li><a href="/llms.txt">Guía en texto para agentes</a></li></ul>' +
  '<p><a href="/agentes/privacidad">Privacidad del conector</a> · <a href="/agentes/terminos">Términos del conector</a></p>');

const connectorPrivacy = mcp && renderPublicPage('Privacidad del conector | Open RTV Colombia', '',
  '<nav><a href="/agentes">Conector de Open RTV Colombia</a></nav>' +
  '<h1>Privacidad del conector</h1>' +
  '<p>El servidor MCP recibe las palabras que el asistente envía para buscar en el catálogo público o el identificador de la ficha solicitada. Usa esos datos para responder a la consulta y la aplicación del servidor no guarda un historial de búsquedas MCP.</p>' +
  '<p>El conector no requiere una cuenta de Open RTV Colombia y no tiene acceso a tus descargas, listas, historial de reproducción o comentarios. El proveedor del asistente maneja la conversación y sus ajustes de privacidad.</p>' +
  '<p>Para reportar un problema, usa el <a href="https://github.com/hefesoftsas/openrtv-colombia/issues">repositorio de Open RTV Colombia</a>.</p>');

const connectorTerms = mcp && renderPublicPage('Términos del conector | Open RTV Colombia', '',
  '<nav><a href="/agentes">Conector de Open RTV Colombia</a></nav>' +
  '<h1>Términos del conector</h1>' +
  '<p>El conector permite buscar títulos en el catálogo público y consultar sus fichas. Las consultas son de solo lectura y devuelven enlaces a Open RTV Colombia.</p>' +
  '<p>Open RTV Colombia es un reproductor independiente. El conector no aloja ni redistribuye videos. El acceso a los contenidos enlazados está sujeto a las condiciones de sus proveedores.</p>' +
  '<p>Para reportar un problema, usa el <a href="https://github.com/hefesoftsas/openrtv-colombia/issues">repositorio de Open RTV Colombia</a>.</p>');

function homeMarkup(snapshot) {
  const entry = snapshot?.featured;
  if (!entry?.title) return '<section class="page-shell"><h1>Open RTV Colombia</h1><p>' + homeDescription + '</p></section>';
  const desktopImage = snapshot.artwork[entry.image] || entry.image;
  const mobileImage = snapshot.artwork[entry.mobile] || entry.mobile;
  const picture = desktopImage ? '<picture>' +
    (mobileImage ? '<source media="(max-width: 767px)" srcset="' + escapeHtml(mobileImage) + '">' : '') +
    '<img class="hero-img" src="' + escapeHtml(desktopImage) + '" alt="" width="1280" height="720" fetchpriority="high"></picture>' : '';
  return '<section class="hero" data-web-catalog-preview>' +
    '<div class="hero-media">' + picture + '</div><div class="hero-scrim"></div><div class="hero-content">' +
    '<h1 class="hero-title">' + escapeHtml(entry.title) + '</h1>' +
    (entry.description ? '<p class="hero-synopsis">' + escapeHtml(entry.description) + '</p>' : '') +
    (entry.id ? '<div class="hero-actions"><a class="btn btn-primary" href="/titulo/' + entry.id + '">Ver detalles</a></div>' : '') +
    '</div></section>' + catalogLinks(snapshot);
}

function preloadFeatured(snapshot) {
  const entry = snapshot?.featured;
  if (!entry?.image) return '';
  const desktopImage = snapshot.artwork[entry.image] || entry.image;
  const mobileImage = snapshot.artwork[entry.mobile] || entry.mobile;
  const preload = (src, media) => '<link rel="preload" as="image" href="' + escapeHtml(src) +
    '" fetchpriority="high"' + (media ? ' media="' + media + '"' : '') + '>';
  return mobileImage
    ? preload(mobileImage, '(max-width: 767px)') + preload(desktopImage, '(min-width: 768px)')
    : preload(desktopImage);
}

function renderDocument(entry, snapshot, errorMessage) {
  const { title, tags } = metaHtml(entry);
  const content = errorMessage ? '<section class="page-shell"><h1>' + escapeHtml(errorMessage) +
    '</h1><a href="/">Volver al catálogo</a></section>' : entry ?
    '<article class="page-shell web-title-summary"><h1>' + escapeHtml(entry.title) + '</h1>' +
    (entry.description ? '<p>' + escapeHtml(entry.description) + '</p>' : '') +
    (entry.summaryOnly ? '<p>La fuente de reproducción no está disponible en este momento.</p>' : '') +
    '<p class="web-site-links"><a href="/">Inicio</a>' +
    (publicOrigin ? ' · <a href="/catalogo">Catálogo de Open RTV Colombia</a>' : '') + '</p></article>' : homeMarkup(snapshot);
  const html = page
    .replace('<!-- app-config -->', () => '<script>window.RTVC_WEB_CONFIG=' +
      inlineJson({
        ...config, artwork: snapshot?.artwork, publicCatalog: publicOrigin ? '/catalogo' : '',
        assistantListings,
        offlineDownloads: Boolean(publicOrigin),
        pushPublicKey: notifications?.publicKey
      }) + ';</script>')
    .replace('<!-- featured-preload -->', () => entry ? '' : preloadFeatured(snapshot))
    .replace(/<title>[^<]*<\/title>/, () => '<title>' + escapeHtml(title) + '</title>\n' + tags)
    .replace('<div id="app-content"></div>', () => '<div id="app-content">' + content + '</div>');
  return prepare(html, types.html);
}

const blankHome = renderDocument();
const missingTitle = renderDocument(null, null, 'Título no encontrado');
const unavailableTitle = renderDocument(null, null, 'La ficha no está disponible ahora');

function getHomePage(snapshot) {
  if (!snapshot) return blankHome;
  if (!homePages.has(snapshot)) homePages.set(snapshot, renderDocument(null, snapshot));
  return homePages.get(snapshot);
}

async function readUpstream(url, maxBytes) {
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
    headers: { 'User-Agent': 'Open RTV Colombia Web (catalog metadata)' }
  });
  if (!response.ok) throw new Error('Fuente no disponible');
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) break;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function metadata(url) {
  if (url.pathname === '/proxy/imdb-suggest') {
    const query = url.searchParams.get('q')?.trim().toLowerCase();
    if (!query || query.length > 80) return { d: [] };
    const result = JSON.parse(await readUpstream(
      'https://v3.sg.media-imdb.com/suggestion/x/' + encodeURIComponent(query) + '.json', 262144
    ));
    return { d: Array.isArray(result.d) ? result.d : [] };
  }
  const id = url.searchParams.get('id') || '';
  if (!/^(m|tv)\/[a-z0-9_]{1,145}$/.test(id)) return {};
  const html = await readUpstream('https://www.rottentomatoes.com/' + id, 2_000_000);
  const match = html.match(/<script[^>]*\bid=["']media-scorecard-json["'][^>]*>([\s\S]*?)<\/script>/);
  if (!match) return {};
  const score = JSON.parse(match[1]);
  return {
    critics: score.criticsScore?.scorePercent,
    audience: score.audienceScore?.scorePercent,
    description: score.description
  };
}

async function handleRequest(req, res) {
  const send = (status, type, content, cache = 'no-cache') => {
    res.writeHead(status, { 'Content-Type': type + (type.startsWith('image/') ? '' : '; charset=utf-8'),
      'X-Content-Type-Options': 'nosniff', 'Cache-Control': cache });
    res.end(req.method === 'HEAD' ? undefined : content);
  };
  if (desktop && (req.headers.host !== '127.0.0.1:42317' || req.headers['sec-fetch-site'] === 'cross-site')) {
    return send(403, 'text/plain', 'Acceso reservado a Open RTV Colombia Desktop');
  }
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    return send(400, 'text/plain', 'Solicitud inválida');
  }
  if (watchParty && url.pathname.startsWith('/api/watch-party/')) {
    return watchParty.handleRequest(req, res, url);
  }
  if (mcp && url.pathname === '/mcp') return mcp.handle(req, res);
  if (notifications && url.pathname === '/api/notifications/subscription') return notifications.handle(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain', 'Método no permitido');
  if (url.pathname === '/version.json') {
    const revision = configEnv('WEB_REVISION');
    return send(200, 'application/json', JSON.stringify({ revision: /^[a-f0-9]{40}$/.test(revision || '') ? revision : null }), 'no-store');
  }
  if (mcp && (req.headers.host || req.headers[':authority']) === mcpHost) {
    if (url.pathname === '/.well-known/openai-apps-challenge' && openAiChallenge) {
      return send(200, 'text/plain', openAiChallenge, 'no-store');
    }
    if (url.pathname === '/.well-known/google-connected-apps' && googleConnectedToken) {
      return send(200, 'application/json', JSON.stringify({ verification_tokens: [googleConnectedToken] }), 'no-store');
    }
  }
  const discovery = mcp?.documents.get(url.pathname);
  if (discovery) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    return send(200, discovery.type, discovery.body, 'public, max-age=3600');
  }
  if (agentGuide && url.pathname === '/agentes') {
    return sendStatic(req, res, await agentGuide, 'public, max-age=300');
  }
  if (connectorPrivacy && url.pathname === '/agentes/privacidad') {
    return sendStatic(req, res, await connectorPrivacy, 'public, max-age=300');
  }
  if (connectorTerms && url.pathname === '/agentes/terminos') {
    return sendStatic(req, res, await connectorTerms, 'public, max-age=300');
  }
  if (allowedOrigin && (url.pathname === '/config.js' || url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/proxy/'))) {
    res.setHeader('Vary', 'Origin');
    if (req.headers.origin === allowedOrigin) res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
  }
  const robots = publicOrigin ? undefined : 'noindex, nofollow';
  const catalogPage = url.pathname === '/catalogo' || url.pathname === '/catalogo/';
  if (legacyHost && req.headers.host === legacyHost && legacyHost !== new URL(publicOrigin).host &&
      (url.pathname === '/' || url.pathname.startsWith('/titulo/') || catalogPage)) {
    res.writeHead(301, { Location: publicOrigin + url.pathname + url.search });
    return res.end();
  }
  if (catalogPage && publicOrigin) {
    if (url.pathname.endsWith('/')) {
      res.writeHead(301, { Location: '/catalogo' });
      return res.end();
    }
    const snapshot = await catalog.refresh();
    if (!snapshot?.items.size) return sendStatic(req, res, await unavailableTitle, 'no-store', 'noindex', 503);
    return sendStatic(req, res, await getDirectoryPage(snapshot), 'public, max-age=300', robots);
  }
  if (/^\/sala\/[A-Za-z0-9]{4,10}\/?$/.test(url.pathname)) {
    return sendStatic(req, res, await getHomePage(catalog.snapshot()), 'no-store', 'noindex, nofollow');
  }
  if (url.pathname === '/' || url.pathname.startsWith('/titulo/')) {
    const id = titleId(url.pathname === '/' ? url.searchParams.get('titulo') : url.pathname.slice(8));
    if (id) {
      if (url.pathname === '/' && publicOrigin) {
        res.writeHead(301, { Location: '/titulo/' + id });
        return res.end();
      }
      let detail;
      try {
        detail = await catalog.title(id);
      } catch {
        return sendStatic(req, res, await unavailableTitle, 'no-store', 'noindex', 503);
      }
      if (!detail) return sendStatic(req, res, await missingTitle, 'no-cache', 'noindex', 404);
      return sendStatic(req, res, await renderDocument(detail), 'no-cache', robots);
    }
    if (url.pathname !== '/') return sendStatic(req, res, await missingTitle, 'no-cache', 'noindex', 404);
    void catalog.refresh();
    return sendStatic(req, res, await getHomePage(catalog.snapshot()), 'no-cache', robots);
  }
  if (url.pathname === '/robots.txt') {
    return send(200, 'text/plain', publicOrigin
      ? 'User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /proxy/\nSitemap: ' + new URL('/sitemap.xml', publicOrigin).href + '\n'
      : 'User-agent: *\nDisallow: /\n', 'no-cache');
  }
  if (url.pathname === '/sitemap.xml' && publicOrigin) {
    const snapshot = await catalog.refresh();
    if (!snapshot?.items.size) return send(503, 'text/plain', 'Catálogo no disponible', 'no-store');
    const urls = ['/', '/catalogo', ...(agentGuide ? ['/agentes'] : []),
      ...[...snapshot.items.keys()].map((id) => '/titulo/' + id)];
    return send(200, 'application/xml', '<?xml version="1.0" encoding="UTF-8"?>' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.map((path) =>
        '<url><loc>' + xml(new URL(path, publicOrigin).href) + '</loc></url>').join('') + '</urlset>', 'public, max-age=300');
  }
  if (url.pathname === '/api/catalog/home') {
    const snapshot = catalog.snapshot() || await catalog.refresh();
    if (!snapshot) return send(503, 'application/json', '{}', 'no-store');
    if (!snapshots.has(snapshot)) snapshots.set(snapshot, prepare(JSON.stringify(snapshot.raw), 'application/json'));
    return sendStatic(req, res, await snapshots.get(snapshot), 'public, max-age=60, stale-while-revalidate=300');
  }
  if (url.pathname.startsWith('/artwork/')) {
    const artwork = await catalog.artwork(url.pathname);
    if (!artwork) return send(404, 'text/plain', 'Imagen no encontrada');
    if (artwork.redirect) {
      res.writeHead(302, { Location: artwork.redirect, 'Cache-Control': 'no-store' });
      return res.end();
    }
    return sendStatic(req, res, artwork, 'public, max-age=2592000, stale-while-revalidate=604800, no-transform');
  }
  if (url.pathname === '/service-worker.js') return sendStatic(req, res, serviceWorker, 'no-cache');
  if (url.pathname === '/api/comment-challenge') {
    if (!publicKey || req.method !== 'GET') return send(404, 'text/plain', 'Verificación no disponible');
    try {
      const upstream = await fetch(supabaseUrl.replace(/\/$/, '') + '/rest/v1/rpc/rtvc_altcha_challenge', {
        method: 'POST',
        headers: { apikey: publicKey, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(8000)
      });
      if (upstream.ok) return send(200, 'application/json', JSON.stringify(await upstream.json()), 'no-store');
    } catch {}
    return send(503, 'application/json', '{"error":"Verificación no disponible"}', 'no-store');
  }
  if (url.pathname === '/config.js') {
    const settings = JSON.stringify({ ...config, artwork: catalog.snapshot()?.artwork });
    return send(200, types.js, 'window.RTVC_WEB_CONFIG = {...' + settings + ', ...window.RTVC_WEB_CONFIG};', 'no-store');
  }
  if (['/proxy/imdb-suggest', '/proxy/rotten-tomatoes'].includes(url.pathname)) {
    const data = await metadata(url).catch(() => null);
    return send(data ? 200 : 502, 'application/json', JSON.stringify(data), data ? 'public, max-age=3600' : 'no-store');
  }
  const asset = assets.get(url.pathname);
  if (!asset) return send(404, 'text/plain', 'Página no encontrada');
  const cache = url.searchParams.get('v') === asset.version ? 'public, max-age=31536000, immutable' : 'no-cache';
  return sendStatic(req, res, asset, cache);
}

if (exportPages) {
  const manifest = JSON.parse(assets.get('/manifest.webmanifest').raw.toString());
  manifest.id = manifest.scope = manifest.start_url = basePath;
  manifest.icons.forEach((icon) => { icon.src = assetPath(icon.src); });
  const files = new Map([...assets].map(([path, asset]) => [path, asset.raw]));
  files.set('/index.html', (await blankHome).raw);
  files.set('/service-worker.js', serviceWorker.raw);
  files.set('/manifest.webmanifest', JSON.stringify(manifest));
  await Promise.all([...files].map(async ([path, content]) => {
    const target = join(exportDirectory, path.slice(1));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }));
} else {
  const certFile = configEnv('WEB_TLS_CERT');
  const keyFile = configEnv('WEB_TLS_KEY');
  if (Boolean(certFile) !== Boolean(keyFile)) {
    throw new Error('Configura ambos archivos TLS para servir Open RTV Colombia por HTTPS.');
  }
  const tls = certFile && {
    cert: await readFile(certFile),
    key: await readFile(keyFile),
    minVersion: 'TLSv1.2'
  };
  const server = tls ? createSecureServer({ ...tls, allowHTTP1: true }, handleRequest) : createHttpServer(handleRequest);
  const host = configEnv('WEB_HOST') || '127.0.0.1';
  const port = Number(process.env.PORT || 4173);
  const scheme = tls ? 'https://' : 'http://';
  void catalog.refresh();
  notifications?.start();
  server.on('close', () => watchParty?.close());
  server.listen(port, host, () => console.log('Open RTV Colombia Web · ' + scheme + host + ':' + server.address().port));
}
