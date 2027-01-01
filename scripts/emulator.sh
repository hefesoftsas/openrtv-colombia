#!/usr/bin/env bash
set -euo pipefail

export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HOME/Library/Android/sdk}}"
export ANDROID_HOME="$ANDROID_SDK_ROOT"
export ANDROID_AVD_HOME="${ANDROID_AVD_HOME:-$HOME/.android/avd}"
export PATH="$ANDROID_SDK_ROOT/emulator:$ANDROID_SDK_ROOT/platform-tools:$PATH"

CMD="${1:-phone}"

case "$CMD" in
  phone)
    AVD="${OPENRTV_AVD_PHONE:-OpenRTV_Phone}"
    ;;
  tablet)
    AVD="${OPENRTV_AVD_TABLET:-OpenRTV_Tablet}"
    ;;
  stop)
    for dev in $(adb devices | awk '/emulator-[0-9]+[[:space:]]+device/{print $1}'); do
      echo "Deteniendo $dev..."
      adb -s "$dev" emu kill || true
    done
    exit 0
    ;;
  *)
    echo "Uso: $0 [phone|tablet|stop]"
    exit 1
    ;;
esac

if ! command -v emulator >/dev/null 2>&1; then
  echo "ERROR: emulator no encontrado en $ANDROID_SDK_ROOT/emulator"
  exit 1
fi

echo "==> Iniciando emulador $AVD ($ANDROID_AVD_HOME)..."
nohup emulator -avd "$AVD" \
  -gpu host \
  -no-boot-anim \
  -no-snapshot-save \
  -netdelay none \
  -netspeed full \
  >"/tmp/${AVD}.log" 2>&1 &

echo "==> PID: $! (log en /tmp/${AVD}.log)"
