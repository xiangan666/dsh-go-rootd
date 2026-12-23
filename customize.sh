#!/system/bin/sh
# dsh-go-rootd KernelSU installer.
SKIPUNZIP=0

ui_print "- DSH Go Root 通道 安装中"
ui_print "- 作者: 相安 3199912548@qq.com"

ARCH_ABI="$(getprop ro.product.cpu.abi 2>/dev/null)"
case "$ARCH_ABI" in
  arm64*|aarch64*) : ;;
  *)
    ui_print "! 仅支持 arm64 设备（当前: $ARCH_ABI）"
    abort "不兼容的设备架构"
    ;;
esac

chmod 755 "$MODPATH/bin/rootd" "$MODPATH/bin/rootdcli" "$MODPATH/bin/ctl" "$MODPATH/bin/aroot" 2>/dev/null
chmod 755 "$MODPATH"/*.sh 2>/dev/null
chmod 644 "$MODPATH/module.prop" 2>/dev/null

# Runtime data lives in /data/adb/dsh-go-rootd and survives module upgrades.
mkdir -p /data/adb/dsh-go-rootd 2>/dev/null
chmod 700 /data/adb/dsh-go-rootd 2>/dev/null

ui_print "- 安装完成；重启后自动启动（可在模块 WebUI 配置）"
ui_print "- 打开模块 WebUI 即可管理通道、执行命令、查看日志与导出 MCP 服务"
