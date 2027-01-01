# Open RTV Colombia

Reproductor para Android TV, teléfonos y tablets Android, con versiones web, PWA y de escritorio. Las apps Android comparten Media3 ExoPlayer y admiten complementos mediante el [configurador web](addon-portal/README.md). Las versiones web y de escritorio usan el catálogo de RTVCPlay y pueden habilitar funciones comunitarias con Supabase.

## Estructura del monorepo
- **`:core` (`co.rtvcplay.core`)** — Librería compartida:
  - `api.js`, `hls.light.min.js`, iconos y recursos vectoriales, y `network_security_config.xml` para conexiones HTTPS.
  - `PlayerActivity` (Media3 ExoPlayer con modo TV D-pad y modo táctil móvil/tablet: gestos de doble toque ±10 s, *scrubbing* con miniatura en vivo, subtítulos, explorador de capítulos/temporadas, reparto/ficha de artista, rotación y Picture-in-Picture).
  - Tarjeta proactiva de **Siguiente episodio** con vista previa 16:9, cuenta regresiva y barra animada `NextEpProgressBar`.
  - `EpisodeBrowser`, `SubtitleMenu`, `PlaybackRanking`, `DeviceMarker`, `ProxyHandler` y `VoiceSearchController`.
- **`:tv`** — App nativa para Android TV / Google TV con navegación D-pad.
- **`:mobile`** — App nativa para **teléfonos y tablets Android**:
  - Teléfonos (`< 768px`): barra superior flotante, barra inferior de navegación (`Inicio`, `Explorar`, `En Vivo`, `Pódcast`, `Mi Lista`), *pull-to-refresh* y *sheet* de detalle a ancho completo.
  - Tablets (`>= 768px` / `>= 1024px`): barra lateral adaptativa (`84px` en vertical con iconos / `214px` en horizontal con etiquetas), grillas de 4–6 columnas y modales centrados (`max-width: 960px`).
  - Paridad completa de funciones: avances en video, `Seguir viendo`, `Top 10` (con Supabase), `Me gusta` / `No me gusta`, IMDb + Rotten Tomatoes, pestañas por fuente, lector extendido de Wikipedia, `Reparto y dirección` → `Ficha de artista`, búsqueda instantánea y por voz, `En Vivo` (TV y radio), `Pódcast`, `Mi Lista`, `Modo Niños` y compartir.

## Cómo configurar Open RTV Colombia

### Asistente inicial (4 pasos)
Al abrir la app por primera vez (sin proveedor configurado), el asistente te guía en 4 pasos:
1. **Bienvenida** → `Siguiente`
2. **Complementos estilo Stremio** → `Siguiente`
3. **Términos y condiciones** (casilla obligatoria de aceptación) → `Aceptar y continuar`
4. **Configurar complementos** — elige una de las 3 opciones:
   - **Opción 1 — 1 botón desde la web (recomendado):** toca **«Abrir configurador web ↗»**, revisa la fuente (por defecto trae el catálogo bajo demanda, pódcast, infantil y los 5 canales en vivo listos) y toca **«⚡ Configurar todo en Open RTV Colombia»**. El enlace `openrtv://install?config=...` (o `intent://...` en Android Chrome) regresa automáticamente a la app y muestra la confirmación **«⚡ Instalar y activar»**.
   - **Opción 2 — URL manual:** despliega *«O pega una URL de manifiesto / proveedor»* e ingresa una URL HTTPS de un `manifest.json`, un servidor CMS compatible, un catálogo JSON o una lista M3U/IPTV.
   - **Opción 3 — Prueba inmediata:** toca **«Usar catálogo libre (Creative Commons)»** para probar el reproductor con obras abiertas de Blender Foundation.

### Gestionar proveedores y límite de descargas
- **Proveedores / Fuentes:** toca el icono de engranaje en la barra superior (móvil) o **Fuentes** en la barra lateral (tablet) para agregar, cambiar o eliminar fuentes en cualquier momento.
- **Descargas privadas:** se guardan únicamente dentro del almacenamiento privado de la app (no se exportan como archivos externos). Desde la pestaña **Descargas** puedes definir el límite máximo entre **`0.5 GB` y `12 GB`** (por defecto **`5 GB`**).

### Publicar tu propio portal configurador (`addon-portal/`)
El portal web vive fuera del APK para que la app no incluya catálogos de terceros preinstalados. Para hospedarlo gratis en **GitHub Pages** o **Cloudflare Pages**:
1. Publica el contenido de [`addon-portal/`](addon-portal/README.md) (`index.html` y `manifests/`).
2. Compila el APK apuntando a tu portal:
   ```bash
   OPENRTV_ADDON_PORTAL_URL="https://TU-USUARIO.github.io/TU-PORTAL/" ./build-apk.sh mobile
   ```

### Firma release local (`keystore.properties`)
Para firmar los APKs en local, crea `keystore.properties` en la raíz con `storeFile`, `storePassword`, `keyAlias` y `keyPassword` (o pasa las variables `RTVC_KEYSTORE_*`). Tanto `keystore.properties` como `*.keystore` están excluidos de Git.

## Versión web

Desde `web/`, ejecuta `bun install --frozen-lockfile`, `bun run build` y `bun run start`. Consulta la [configuración de RTVCPlay Web](web/README.md) para habilitar la comunidad de Supabase.

## Versión de escritorio

La [guía de RTVCPlay Desktop](desktop/README.md) explica cómo generar los instaladores para macOS, Windows y Linux.

## Compilar APKs de producción (R8 + firma release)
```bash
./build-apk.sh          # Compila :tv y :mobile (por defecto)
./build-apk.sh tv       # Solo Android TV
./build-apk.sh mobile   # Solo teléfonos y tablets
```
Los APKs firmados se generan localmente en `dist/` (excluidos de Git):
- `dist/rtvcplay-tv-release.apk` (copia en `dist/rtvcplay-tv.apk`)
- `dist/rtvcplay-mobile-release.apk` (copia en `dist/rtvcplay-mobile.apk`)

Para habilitar **rankings y reacciones** con Supabase:
```bash
RTVC_SUPABASE_URL=https://mi-proyecto.supabase.co \
RTVC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_ejemplo ./build-apk.sh all
```

## Integración continua

GitHub Actions comprueba la compilación web, las rutas PWA y los APK de depuración de móvil y TV en cada pull request y push a `main`. El flujo **Compilar RTVCPlay Desktop** empaqueta las versiones de macOS, Windows y Linux cuando cambia su código en `main` y también se puede ejecutar manualmente. Los instaladores se descargan como artefactos de la ejecución.

## Emuladores de Android

Configura `ANDROID_SDK_ROOT` y `ANDROID_AVD_HOME` si el SDK o los emuladores están en una ubicación distinta de la predeterminada.

```bash
./scripts/emulator.sh phone   # Inicia RTVCPlay_Phone (Pixel 8, API 35 arm64)
./scripts/emulator.sh tablet  # Inicia RTVCPlay_Tablet (Pixel Tablet, API 35 arm64)
./scripts/emulator.sh stop    # Detiene emuladores activos
```

## Instalar por ADB
```bash
# Android TV
adb connect IP_DEL_TV:5555
adb -s IP_DEL_TV:5555 install -r dist/rtvcplay-tv-release.apk

# Teléfono o tablet (con Depuración inalámbrica emparejada)
adb pair IP:PUERTO_EMPAREJAMIENTO CODIGO
adb connect IP:PUERTO_CONEXION
adb -s IP:PUERTO_CONEXION install -r dist/rtvcplay-mobile-release.apk
```

## Licencia y atribución obligatoria

Este proyecto se distribuye bajo la **[Licencia Apache 2.0](LICENSE)** (ver también [`NOTICE`](NOTICE)).

**Atribución obligatoria (Secciones 4(c) y 4(d) de Apache License 2.0):** si copias, haces fork, modificas o redistribuyes este proyecto —en código fuente o compilado (APK, AAB, web o escritorio)— debes:
1. Incluir una copia de [`LICENSE`](LICENSE) y conservar intacto el archivo [`NOTICE`](NOTICE).
2. Publicar una atribución visible al autor original (**Jose Douglas Ramirez / chibchombiano26**) y al repositorio original de **Open RTV Colombia** en la documentación, pantalla *Acerca de* o ficha de distribución.
3. Indicar claramente cualquier cambio realizado sobre los archivos originales.
