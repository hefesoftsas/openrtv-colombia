# RTVCPlay Desktop

La aplicación usa Tauri para la ventana y un ejecutable de Bun para servir la web en `127.0.0.1:42317`. La compilación incorpora la interfaz web, el reproductor y el caché PWA. La aplicación se distribuye con el ejecutable auxiliar y funciona sin instalar Node.js ni Bun en el equipo del espectador.

Compila en el sistema de destino con Bun 1.5, Rust estable y las [dependencias de Tauri](https://v2.tauri.app/start/prerequisites/).

```sh
bun install --cwd web --frozen-lockfile
bun install --cwd desktop --frozen-lockfile
cd desktop
bun run build --bundles app,dmg
```

Para generar el DMG de Intel desde Apple Silicon, añade el objetivo `x86_64-apple-darwin` con Rust, configura `RTVC_DESKTOP_TARGET=x86_64-apple-darwin` y pasa `--target x86_64-apple-darwin` a la compilación.

Usa `--bundles nsis` en Windows y `--bundles deb,appimage` en Linux. Los instaladores se generan en `desktop/src-tauri/target/release/bundle/`. El workflow **Compilar RTVCPlay Desktop** genera los instaladores en cada sistema y los deja como artefactos de la ejecución. Estos paquetes de prueba no tienen firma de distribución ni notarización. Para generar un DMG firmado localmente, usa `APPLE_SIGNING_IDENTITY=- bun run build --bundles app,dmg` desde `desktop/`.

## Comunidad y catálogo

El catálogo y la reproducción funcionan con sus fuentes habituales. Para habilitar comentarios, ALTCHA y rankings, copia [`community.env.example`](community.env.example) como `community.env` en el directorio de configuración `co.rtvcplay.desktop` del sistema, con `RTVC_SUPABASE_URL` y `RTVC_SUPABASE_PUBLISHABLE_KEY` (consulta la [guía completa de Supabase](../supabase/README.md)). La ruta habitual es `~/Library/Application Support/co.rtvcplay.desktop` en macOS, `%APPDATA%\co.rtvcplay.desktop` en Windows o `$XDG_CONFIG_HOME/co.rtvcplay.desktop` en Linux, con `~/.config` como valor predeterminado. Cierra y abre la aplicación para leer el archivo. La clave publicable se configura fuera de los instaladores.
