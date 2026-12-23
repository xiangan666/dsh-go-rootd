#!/system/bin/sh
# dsh-go-rootd uninstall: stop daemon and remove runtime data it created.
MODDIR=${0%/*}
[ "$MODDIR" = "$0" ] && MODDIR=$(pwd)

if [ -f "$MODDIR/bin/ctl" ]; then
  sh "$MODDIR/bin/ctl" stop >/dev/null 2>&1
fi
pkill -x rootd 2>/dev/null

rm -rf /data/adb/dsh-go-rootd
rm -f /sdcard/Download/DSH-Go/rootd.token /sdcard/Download/DSH-Go/aroot.conf /sdcard/Download/DSH-Go/aroot
rm -rf /sdcard/Download/DSH-Go/mcp
rm -rf /sdcard/Download/DSH-Go/skills
rm -rf /data/user/0/io.github.ccch1mneyyy.dsh_app/files/runtime/rootfs/root/.dsh/skills/dsh-go-rootd-aroot
rm -rf /data/user/0/io.github.ccch1mneyyy.dsh_app/files/runtime/rootfs/root/.dsh/skills/dsh-go-rootd-mcp
rm -f /data/local/tmp/rootd
