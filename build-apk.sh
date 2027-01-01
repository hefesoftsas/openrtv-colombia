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

if [ -z "${ANDROID_HOME:-}" ]; then
  if [ -d "$HOME/Library/Android/sdk" ]; then
    export ANDROID_HOME="$HOME/Library/Android/sdk"
  elif [ -d "$HOME/Android/Sdk" ]; then
    export ANDROID_HOME="$HOME/Android/Sdk"
  else
    export ANDROID_HOME="$HOME/Library/Android/sdk"
  fi
fi
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="${JAVA_HOME:+$JAVA_HOME/bin:}$ANDROID_HOME/platform-tools:/opt/homebrew/bin:$PATH"

if [ ! -f "$PROJECT_DIR/gradlew" ]; then
  echo "ERROR: gradlew no encontrado en $PROJECT_DIR"
  exit 1
fi

TASKS=()
MODE="apk"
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
  aab)
    MODE="aab"
    TASKS=(":tv:bundleRelease" ":mobile:bundleRelease")
    ;;
  aab-tv)
    MODE="aab"
    TASKS=(":tv:bundleRelease")
    ;;
  aab-mobile)
    MODE="aab"
    TASKS=(":mobile:bundleRelease")
    ;;
  *)
    echo "Uso: $0 [all|tv|mobile|aab|aab-tv|aab-mobile]"
    exit 1
    ;;
esac

if [ "$MODE" = "aab" ]; then
  echo "==> Compilando Android App Bundle(s) para Google Play (release firmado + R8): ${TASKS[*]}..."
else
  echo "==> Compilando APK(s) de producción (release firmado + R8): ${TASKS[*]}..."
fi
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

copy_aab() {
  local mod="$1"
  local out_aab="$PROJECT_DIR/${mod}/build/outputs/bundle/release/${mod}-release.aab"
  if [ ! -f "$out_aab" ]; then
    echo "ERROR: No se generó $out_aab"
    exit 1
  fi
  cp -f "$out_aab" "$PROJECT_DIR/dist/openrtv-${mod}-release.aab"
}

if [ "$MODE" = "aab" ]; then
  if [[ "$TARGET" == "aab" || "$TARGET" == "aab-tv" ]]; then
    copy_aab "tv"
  fi
  if [[ "$TARGET" == "aab" || "$TARGET" == "aab-mobile" ]]; then
    copy_aab "mobile"
  fi
  echo "==> ¡Listo! App Bundle(s) generados en dist/:"
  ls -lh "$PROJECT_DIR/dist/"*.aab
else
  if [[ "$TARGET" == "all" || "$TARGET" == "tv" ]]; then
    copy_and_verify "tv"
  fi
  if [[ "$TARGET" == "all" || "$TARGET" == "mobile" ]]; then
    copy_and_verify "mobile"
  fi
  echo "==> ¡Listo! APK(s) generados en dist/:"
  ls -lh "$PROJECT_DIR/dist/"*.apk
fi
