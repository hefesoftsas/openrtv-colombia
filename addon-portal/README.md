# Open RTV Colombia Addon Portal (configurador web estilo Stremio / Torrentio)

Esta carpeta vive **fuera** del APK de Android para que la app **Open RTV Colombia** se compile sin ninguna URL ni catálogo de terceros preconfigurado.

## Publicar gratis en 3 pasos (GitHub Pages o Cloudflare Pages)

1. Crea un repositorio público (ej. `openrtv-colombia-addons`) y sube el contenido de esta carpeta (`index.html` y `manifests/`).
2. Activa **GitHub Pages** (Settings → Pages → Branch `main` / root) o conéctalo a **Cloudflare Pages**.
3. Compila el APK apuntando a tu portal publicado:
   ```bash
   OPENRTV_ADDON_PORTAL_URL="https://TU-USUARIO.github.io/openrtv-colombia-addons/" ./build-apk.sh mobile
   ```

Cuando el usuario toque **«Abrir configurador web ↗»** en el paso 4 del asistente, se abrirá tu página, podrá elegir su configuración y al tocar **«Instalar en Open RTV Colombia»** el enlace `openrtv://install?config=...` devolverá al usuario a la app con el complemento listo para confirmar e instalar en un toque.
