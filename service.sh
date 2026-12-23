#!/system/bin/sh
# dsh-go-rootd late_start service: start the root channel after boot.
MODDIR=${0%/*}
[ "$MODDIR" = "$0" ] && MODDIR=$(pwd)
DATA=/data/adb/dsh-go-rootd

# Wait for the framework/boot to finish (storage and getprop available).
i=0
while [ "$(getprop sys.boot_completed 2>/dev/null)" != "1" ] && [ "$i" -lt 120 ]; do
  sleep 1
  i=$((i + 1))
done

AUTO_START=1
if [ -f "$DATA/config" ]; then
  . "$DATA/config"
fi
if [ "$AUTO_START" = "0" ]; then
  exit 0
fi

mkdir -p "$DATA" 2>/dev/null
chmod 700 "$DATA" 2>/dev/null
sh "$MODDIR/bin/ctl" start >/dev/null 2>&1
