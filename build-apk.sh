#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$PROJECT_DIR"

TARGET="${1:-all}"

if [ -d "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home" ]; then
  export JAVA_HOME="/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
elif [ -z "${JAVA_HOME:-}" ]; then
  if /usr/libexec/java_home -v 17 >/dev/null 2>&1; then
    export JAVA_HOME="$(/usr/libexec/java_home -v 17)"
  fi
fi

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="${JAVA_HOME:+$JAVA_HOME/bin:}$ANDROID_HOME/platform-tools:/opt/homebrew/bin:$PATH"

if [ ! -f "$PROJECT_DIR/gradlew" ]; then
  echo "ERROR: gradlew no encontrado en $PROJECT_DIR"
  exit 1
fi

TASKS=()
case "$TARGET" in
  all)
    TASKS=(":tv:assembleRelease" ":mobile:assembleRelease")
    ;;
  tv)
    TASKS=(":tv:assembleRelease")
    ;;
  mobile)
    TASKS=(":mobile:assembleRelease")
    ;;
  *)
    echo "Uso: $0 [all|tv|mobile]"
    exit 1
    ;;
esac

echo "==> Compilando APK(s) de producción (release firmado + R8): ${TASKS[*]}..."
"$PROJECT_DIR/gradlew" --no-daemon "${TASKS[@]}"

mkdir -p "$PROJECT_DIR/dist"
APKSIGNER="$ANDROID_HOME/build-tools/35.0.0/apksigner"

copy_and_verify() {
  local mod="$1"
  local out_apk="$PROJECT_DIR/${mod}/build/outputs/apk/release/${mod}-release.apk"
  if [ ! -f "$out_apk" ]; then
    echo "ERROR: No se generó $out_apk"
    exit 1
  fi
  cp -f "$out_apk" "$PROJECT_DIR/dist/rtvcplay-${mod}-release.apk"
  cp -f "$out_apk" "$PROJECT_DIR/dist/rtvcplay-${mod}.apk"
  if [ -x "$APKSIGNER" ]; then
    echo "==> Verificando firma de rtvcplay-${mod}-release.apk..."
    "$APKSIGNER" verify "$PROJECT_DIR/dist/rtvcplay-${mod}-release.apk"
  fi
}

if [[ "$TARGET" == "all" || "$TARGET" == "tv" ]]; then
  copy_and_verify "tv"
fi
if [[ "$TARGET" == "all" || "$TARGET" == "mobile" ]]; then
  copy_and_verify "mobile"
fi

echo "==> ¡Listo! APK(s) generados en dist/:"
ls -lh "$PROJECT_DIR/dist/"*.apk
