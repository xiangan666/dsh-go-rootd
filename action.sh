#!/system/bin/sh
# dsh-go-rootd action button (KernelSU manager): show channel status.
MODDIR=${0%/*}
[ "$MODDIR" = "$0" ] && MODDIR=$(pwd)

echo "== DSH Go Root 通道 =="
OUT=$(sh "$MODDIR/bin/ctl" status 2>/dev/null)
echo "$OUT"
if echo "$OUT" | grep -q '"running":true'; then
  echo ""
  echo "状态: 运行中 — 请打开模块 WebUI 管理、执行命令与查看日志"
else
  echo ""
  echo "状态: 已停止 — 打开模块 WebUI 点击「启动 rootd」"
fi
