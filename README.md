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
