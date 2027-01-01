# Open RTV Colombia — Landing y Configurador de Complementos

Esta carpeta contiene la **landing oficial** y el **configurador web estilo Stremio / Torrentio** de **Open RTV Colombia**. Vive **fuera** de los APKs de Android y Android TV para que la app se compile sin ninguna URL ni catálogo de terceros preconfigurado.

## URL oficial (GitHub Pages)

El workflow [`.github/workflows/pages.yml`](../.github/workflows/pages.yml) publica automáticamente esta carpeta en:

- **Portal interactivo (Móvil / Tablet y Android TV):** `https://hefesoftsas.github.io/openrtv-colombia/`
- **Manifiesto directo:** `https://hefesoftsas.github.io/openrtv-colombia/manifests/medios-publicos-co.json`

La página incluye selector **Móvil / Tablet** (`com.openrtv.colombia.mobile`) vs **Android TV** (`com.openrtv.colombia.tv`), autodetección de TV (`?target=tv` o User-Agent) y botón para copiar la URL directa del manifiesto para Android TV.

## Publicar tu propio portal

1. Activa **GitHub Pages** (Settings → Pages → Source: **GitHub Actions**) en tu fork, o sube `index.html` y `manifests/` a Cloudflare Pages.
2. Compila ambos APKs apuntando a tu portal publicado:
   ```bash
   OPENRTV_ADDON_PORTAL_URL="https://TU-USUARIO.github.io/TU-REPO/" ./build-apk.sh all
   ```
