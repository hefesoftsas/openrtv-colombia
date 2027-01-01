# Open RTV Colombia

[Abrir la app web de Open RTV Colombia](https://openrtv.cloud.hefesoft.com/) · [Explorar el catálogo](https://openrtv.cloud.hefesoft.com/catalogo) · [Descargar para Android, TV y escritorio](https://hefesoftsas.github.io/openrtv-colombia/)

Los clientes MCP pueden consultar el catálogo público con [la guía de conexión para agentes](https://openrtv.cloud.hefesoft.com/agentes).

Monorepo multiplataforma de **Open RTV Colombia**: reproductor nativo para **Android TV**, **teléfonos y tablets Android**, más clientes **Web / PWA**, **Escritorio (macOS, Windows y Linux)**, un **portal configurador de complementos estilo Stremio** y migraciones de **Supabase** para funciones comunitarias (rankings Top 10, reacciones, comentarios en hilos y verificación anti-spam ALTCHA).

## Arquitectura del monorepo

| Módulo / Carpeta | Descripción | Salida principal |
| --- | --- | --- |
| `:core` (`core/`) | Librería Android compartida: Media3 ExoPlayer, Picture-in-Picture, subtítulos, gestos, `OfflineDownloadManager` (límite 0.5–12 GB), `ProviderStore`, `LaunchSplashView`, `VoiceSearchController`, `ProxyHandler`, `PlaybackRanking` y `api.js` | AAR interno consumido por `:mobile` y `:tv` |
| `:mobile` (`mobile/`) | App Android para **teléfonos y tablets** (`com.openrtv.colombia.mobile`): asistente de 4 pasos, complementos `openrtv://install`, descargas privadas, navegación flotante estilo Netflix y diseño adaptativo para tablet | APK / AAB en `dist/` |
| `:tv` (`tv/`) | App Android para **Android TV / Google TV** (`com.openrtv.colombia.tv`) con navegación D-pad y reproductor profesional | APK / AAB en `dist/` |
| `web/` | Cliente **Web / PWA** compilado con Bun y servido por Node.js (HTTP/2 con TLS, Brotli/gzip, SEO y reto ALTCHA) | `web/build/` + servidor `node server.mjs` |
| `desktop/` | App de **Escritorio** con Tauri 2 + sidecar de Bun para **macOS, Windows y Linux** | `.dmg`, `.app`, `.exe` (NSIS), `.deb`, `.AppImage` |
| `addon-portal/` | **Configurador web externo** estilo Stremio/Torrentio para **Android y Android TV** con enlaces `openrtv://install?config=...` (vive fuera del APK) | [GitHub Pages](https://hefesoftsas.github.io/openrtv-colombia/) |
| `supabase/` | **6 migraciones SQL** (esquema privado `rtvc_private`, RLS, RPCs `SECURITY DEFINER`, `pg_cron` y ALTCHA) — ver [`supabase/README.md`](supabase/README.md) | Backend opcional de comunidad |

## Requisitos previos

| Plataforma / Cliente | Herramientas requeridas |
| --- | --- |
| Android (`:mobile` y `:tv`) | **JDK 17**, **Android SDK 35** (`platform-tools`, `platforms;android-35`, `build-tools;35.0.0`) |
| Web / PWA (`web/`) | **Bun ≥ 1.5**, **Node.js ≥ 22** |
| Escritorio (`desktop/`) | **Bun ≥ 1.5**, **Rust estable**, [dependencias de Tauri v2](https://v2.tauri.app/start/prerequisites/) |
| Supabase (`supabase/`) | Proyecto en Supabase Cloud o **Supabase CLI** (opcional Docker para entorno local) |
| Addon Portal (`addon-portal/`) | Cuenta en GitHub Pages o Cloudflare Pages (solo archivos estáticos) |

---

## Despliegue de cada cliente

### 1. Android Móvil y Tablet (`:mobile`)

#### Firma release (`keystore.properties`)
1. Copia la plantilla [`keystore.properties.example`](keystore.properties.example) como `keystore.properties` en la raíz del repo (ignorado por Git).
2. Genera tu keystore si aún no tienes uno:
   ```bash
   keytool -genkeypair -v -keystore openrtv-release.keystore \
     -alias openrtv -keyalg RSA -keysize 2048 -validity 10000
   ```
3. Completa `storeFile`, `storePassword`, `keyAlias` y `keyPassword` en `keystore.properties`. Si usas variables de entorno, configura `OPENRTV_KEYSTORE_PATH`, `OPENRTV_KEYSTORE_PASS`, `OPENRTV_KEY_ALIAS` y `OPENRTV_KEY_PASS`.

#### Compilar APK o App Bundle (Google Play)
```bash
# APK release firmado con R8 (se guarda en dist/openrtv-mobile-release.apk)
./build-apk.sh mobile

# App Bundle (.aab) para Google Play (se guarda en dist/openrtv-mobile-release.aab)
./build-apk.sh aab-mobile
```
Para apuntar a tu propio portal de complementos y activar Supabase:
```bash
OPENRTV_ADDON_PORTAL_URL="https://TU-USUARIO.github.io/TU-PORTAL/" \
OPENRTV_SUPABASE_URL="https://TU_PROJECT_REF.supabase.co" \
OPENRTV_SUPABASE_PUBLISHABLE_KEY="sb_publishable_TU_CLAVE" \
./build-apk.sh mobile
```

#### Instalar por ADB (conservando datos)
```bash
adb pair IP:PUERTO_EMPAREJAMIENTO CODIGO
adb connect IP:PUERTO_CONEXION
adb -s IP:PUERTO_CONEXION install -r dist/openrtv-mobile-release.apk
```

#### Emuladores Android
```bash
./scripts/emulator.sh phone   # OpenRTV_Phone (Pixel 8, API 35)
./scripts/emulator.sh tablet  # OpenRTV_Tablet (Pixel Tablet, API 35)
./scripts/emulator.sh stop    # Detener emuladores activos
```

---

### 2. Android TV / Google TV (`:tv`)

Usa el mismo `keystore.properties` o las mismas variables de firma de Android móvil.

```bash
# APK release para TV (dist/openrtv-tv-release.apk)
./build-apk.sh tv

# App Bundle (.aab) para Google Play TV (dist/openrtv-tv-release.aab)
./build-apk.sh aab-tv

# Compilar móvil + TV en una sola corrida
./build-apk.sh all     # APKs
./build-apk.sh aab     # AABs
```
Instalar en Android TV por red local:
```bash
adb connect IP_DEL_TV:5555
adb -s IP_DEL_TV:5555 install -r dist/openrtv-tv-release.apk
```

---

### 3. Web y PWA (`web/`)

```bash
cd web
cp .env.example .env   # Opcional: agrega OPENRTV_SUPABASE_URL y OPENRTV_SUPABASE_PUBLISHABLE_KEY
bun install --frozen-lockfile
bun run build
bun run start
```
Abre `http://127.0.0.1:4173`.

**Producción (HTTPS + SEO):**
- Define `OPENRTV_WEB_HOST=0.0.0.0` y `PORT=4173` (o tu puerto preferido).
- Termina TLS en tu proxy reverso (Nginx, Caddy, Cloudflare) **o** configura `OPENRTV_WEB_TLS_CERT` y `OPENRTV_WEB_TLS_KEY` para que Node sirva HTTP/2 con TLS directamente.
- Define `OPENRTV_WEB_PUBLIC_ORIGIN=https://tu-dominio.com` para activar URLs canónicas, `/robots.txt`, `/sitemap.xml` y JSON-LD.
- Las reacciones y comentarios en navegador requieren HTTPS (o `127.0.0.1`/`localhost`).

Consulta todos los detalles (red LAN en macOS, PWA e iOS/Safari, matriz de resoluciones) en [`web/README.md`](web/README.md).

---

### 4. Escritorio (`desktop/` — macOS, Windows y Linux)

```bash
bun install --cwd web --frozen-lockfile
bun install --cwd desktop --frozen-lockfile
cd desktop

# macOS (Apple Silicon / Intel)
bun run build --bundles app,dmg

# Windows
bun run build --bundles nsis

# Linux
bun run build --bundles deb,appimage
```
Los instaladores se generan en `desktop/src-tauri/target/release/bundle/`.
- **DMG Intel desde Apple Silicon:** instala el target Rust `x86_64-apple-darwin` y ejecuta `OPENRTV_DESKTOP_TARGET=x86_64-apple-darwin bun run build --bundles app,dmg --target x86_64-apple-darwin`.
- **Firma local rápida en macOS:** `APPLE_SIGNING_IDENTITY=- bun run build --bundles app,dmg`.
- **Compilación en GitHub Actions:** un tag de versión genera los instaladores de macOS, Windows y Linux. Consulta [Publicar una versión](#publicar-una-versión).
- **Comunidad con Supabase:** copia [`desktop/community.env.example`](desktop/community.env.example) como `community.env` en `com.openrtv.colombia.desktop` (ver [`desktop/README.md`](desktop/README.md)).

---

### 5. Portal configurador de complementos (`addon-portal/`)

El portal web vive **fuera** de los APKs y se publica automáticamente en GitHub Pages mediante [`.github/workflows/pages.yml`](.github/workflows/pages.yml):
- Portal interactivo (Móvil / Tablet y Android TV): `https://hefesoftsas.github.io/openrtv-colombia/`
- Política de privacidad (Google Play): `https://hefesoftsas.github.io/openrtv-colombia/privacidad.html`
- Manifiesto directo (usado por *Auto-configurar 1 clic* en TV): `https://hefesoftsas.github.io/openrtv-colombia/manifests/medios-publicos-co.json`

Para alojar tu propio fork, publica `addon-portal/` en GitHub Pages o Cloudflare Pages y compila con `OPENRTV_ADDON_PORTAL_URL`. Consulta [`addon-portal/README.md`](addon-portal/README.md).

---

## Integración con Supabase

Supabase es **opcional**: sin él funcionan el catálogo, la reproducción HLS, *Mi Lista*, *Seguir viendo*, búsqueda y descargas privadas en Android. Al conectarlo se activan **Top 10**, **Me gusta / No me gusta**, **comentarios en hilos con reacciones** y protección anti-spam **ALTCHA**.

Resumen rápido:
1. Crea un proyecto en Supabase y aplica las 6 migraciones de `supabase/migrations/`:
   ```bash
   supabase login
   supabase link --project-ref TU_PROJECT_REF
   supabase db push
   ```
2. Copia `Project URL` (`https://<ref>.supabase.co`) y la **Publishable Key** (`sb_publishable_...`) desde *Project Settings → API Keys*.
3. Conecta los clientes usando [`supabase/README.md`](supabase/README.md) (Android por variables de compilación, Web en `web/.env`, Desktop en `community.env`).

---

## Variables de entorno del monorepo

Plantilla completa en [`.env.example`](.env.example):

| Variable | Clientes | Uso |
| --- | --- | --- |
| `OPENRTV_SUPABASE_URL` | Android, Web, Desktop | URL del proyecto (`https://<ref>.supabase.co`) |
| `OPENRTV_SUPABASE_PUBLISHABLE_KEY` | Android, Web, Desktop | Clave pública moderna (`sb_publishable_...`). Nunca usar `service_role` |
| `OPENRTV_ADDON_PORTAL_URL` | Android (`:mobile`, `:tv`) | URL HTTPS del portal configurador externo |
| `OPENRTV_KEYSTORE_PATH` / `OPENRTV_KEYSTORE_PASS` / `OPENRTV_KEY_ALIAS` / `OPENRTV_KEY_PASS` | Android (`:mobile`, `:tv`) | Alternativa por entorno a `keystore.properties` |
| `OPENRTV_WEB_CMS_URL` / `OPENRTV_WEB_HLS_TEMPLATE` / `OPENRTV_WEB_ARTWORK_ORIGIN` / `OPENRTV_WEB_PROVIDER_NAME` | Web | Catálogo CMS opcional en servidor (si se omite, no hay URL preconfigurada) |
| `OPENRTV_WEB_HOST` / `PORT` | Web | Interfaz y puerto del servidor Node.js (por defecto `127.0.0.1:4173`) |
| `OPENRTV_WEB_PUBLIC_ORIGIN` | Web | Origen HTTPS público (activa canonical URLs, `robots.txt` y `sitemap.xml`) |
| `OPENRTV_WEB_TLS_CERT` / `OPENRTV_WEB_TLS_KEY` | Web | Certificado y clave privada opcionales para HTTP/2 + TLS directo |
| `OPENRTV_DESKTOP_TARGET` | Desktop | Target de compilación cruzada del sidecar de Bun (ej. `x86_64-apple-darwin`) |

---

## Configuración para usuarios finales (Android)

Al abrir **Open RTV Colombia** por primera vez, el asistente de 4 pasos guía al usuario:
1. **Bienvenida** → `Siguiente`
2. **Complementos estilo Stremio** → `Siguiente`
3. **Términos y condiciones** (aceptación obligatoria) → `Aceptar y continuar`
4. **Configurar fuente** — 3 opciones:
   - **1 botón desde la web (recomendado):** abre el configurador externo, revisa la fuente (VOD, pódcast, infantil y canales en vivo) y regresa automáticamente vía `openrtv://install?config=...`.
   - **URL manual:** pega una URL HTTPS de un `manifest.json`, CMS compatible, catálogo JSON o lista M3U/IPTV.
   - **Catálogo libre:** prueba inmediata con obras Creative Commons de Blender Foundation.

- **Gestionar proveedores:** icono de engranaje (móvil) o **Fuentes** (tablet).
- **Descargas privadas:** se guardan solo dentro del almacenamiento privado de la app, con límite configurable entre **`0.5 GB` y `12 GB`** (por defecto **`5 GB`**).

---

## Integración continua (GitHub Actions)

- **[`ci.yml`](.github/workflows/ci.yml)** compila la web, verifica los recursos PWA y comprueba la compilación Java de Android móvil y TV en cada push a `main` y pull request. Un nuevo push cancela las comprobaciones anteriores de la misma referencia.
- **[`desktop.yml`](.github/workflows/desktop.yml)** genera el DMG para Apple Silicon, el instalador NSIS de Windows x64 y los paquetes Linux x64 `.deb` y `.AppImage` solo al subir un tag que empiece con `v`.
- **[`pages.yml`](.github/workflows/pages.yml)** despliega el portal estático desde `addon-portal/` cuando cambia en `main` o cuando se ejecuta manualmente. La web/PWA completa se despliega aparte con [Bun y Node.js](web/README.md).

### Publicar una versión

1. Actualiza las versiones de escritorio y Android que vayas a distribuir. En Android, aumenta también el `versionCode` de cada app que publiques. Integra esos cambios en `main` y comprueba que el CI pasó.
2. Crea un tag nuevo sobre ese commit de `main` y sube solo ese tag. Si el tag ya existe, usa una versión nueva.

   ```bash
   git switch main
   git pull --ff-only origin main
   version=1.0.3
   git tag -a "v$version" -m "Open RTV Colombia $version"
   git push origin "refs/tags/v$version"
   ```

3. En [Actions](https://github.com/hefesoftsas/openrtv-colombia/actions), abre **Compilar Open RTV Colombia Desktop** para ese tag y descarga los tres artefactos cuando termine. Compila los APK de móvil y TV desde el mismo tag en una copia de trabajo con acceso al keystore de producción usando `./build-apk.sh all`. Los archivos firmados quedan en `dist/`. Conserva la misma clave de firma para que Android acepte las actualizaciones.
4. Reúne los seis instaladores en un directorio vacío. Usa nombres que incluyan `windows-x64`, `macos-arm64`, `linux-x64`, `android-mobile` o `android-tv` según corresponda. El portal usa esos nombres para encontrar las descargas del último release. Coloca una copia de `LICENSE` y `NOTICE` junto a los adjuntos.

   ```bash
   shasum -a 256 ./*.exe ./*.dmg ./*.deb ./*.AppImage ./*.apk > SHA256SUMS.txt
   shasum -a 256 -c SHA256SUMS.txt
   gh release create "v$version" --repo hefesoftsas/openrtv-colombia \
     --verify-tag --draft --title "Open RTV Colombia v$version" \
     ./*.exe ./*.dmg ./*.deb ./*.AppImage ./*.apk SHA256SUMS.txt LICENSE NOTICE
   ```

5. Revisa los adjuntos y las notas en el borrador. Publícalo desde GitHub Releases cuando esté listo. El portal consulta el último release público de GitHub para actualizar las descargas.

---

## Licencia y atribución obligatoria

Este proyecto se distribuye bajo la **[Licencia Apache 2.0](LICENSE)** (ver también [`NOTICE`](NOTICE)).

**Atribución obligatoria (Secciones 4(c) y 4(d) de Apache License 2.0):** si copias, haces fork, modificas o redistribuyes este proyecto —en código fuente o compilado (APK, AAB, web o escritorio)— debes:
1. Incluir una copia de [`LICENSE`](LICENSE) y conservar intacto el archivo [`NOTICE`](NOTICE).
2. Publicar la atribución **hefesoftlabs** en la documentación, pantalla *Acerca de* o ficha de distribución.
3. Indicar claramente cualquier cambio realizado sobre los archivos originales.
