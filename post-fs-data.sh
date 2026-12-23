#!/system/bin/sh
# dsh-go-rootd post-fs-data: prepare data directory and permissions.
MODDIR=${0%/*}
[ "$MODDIR" = "$0" ] && MODDIR=$(pwd)
DATA=/data/adb/dsh-go-rootd

mkdir -p "$DATA" 2>/dev/null
chmod 700 "$DATA" 2>/dev/null

chmod 755 "$MODDIR/bin/rootd" "$MODDIR/bin/rootdcli" "$MODDIR/bin/ctl" "$MODDIR/bin/aroot" 2>/dev/null
chmod 755 "$MODDIR"/*.sh 2>/dev/null
