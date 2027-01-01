# Open RTV Colombia Addon Portal (configurador web estilo Stremio / Torrentio)

Esta carpeta vive **fuera** de los APKs de Android y Android TV para que **Open RTV Colombia** se compile sin ninguna URL ni catálogo de terceros preconfigurado.

## URL oficial (GitHub Pages)

El workflow [`.github/workflows/pages.yml`](../.github/workflows/pages.yml) publica automáticamente esta carpeta en:

- **Portal interactivo (Móvil / Tablet y Android TV):** `https://chibchombiano26.github.io/rtvcplay-android-tv/`
- **Manifiesto directo:** `https://chibchombiano26.github.io/rtvcplay-android-tv/manifests/medios-publicos-co.json`

La página incluye selector **Móvil / Tablet** (`com.openrtv.colombia.mobile`) vs **Android TV** (`com.openrtv.colombia.tv`), autodetección de TV (`?target=tv` o User-Agent) y botón para copiar la URL directa del manifiesto para Android TV.

## Publicar tu propio portal

1. Activa **GitHub Pages** (Settings → Pages → Source: **GitHub Actions**) en tu fork, o sube `index.html` y `manifests/` a Cloudflare Pages.
2. Compila ambos APKs apuntando a tu portal publicado:
   ```bash
   OPENRTV_ADDON_PORTAL_URL="https://TU-USUARIO.github.io/TU-REPO/" ./build-apk.sh all
   ```
