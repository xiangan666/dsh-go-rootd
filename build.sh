#!/bin/sh
# Build the KernelSU module zip. Requires gcc (static arm64 target) and zip.
# Works on the Ubuntu/Android proot environment; binaries are staged in /tmp so
# they get proper executable bits even when the repo lives on noexec /sdcard.
set -e
cd "$(dirname "$0")"
SRC=$(pwd)
VERSION=$(sed -n 's/^version=//p' module.prop | tr -d '\r')
CC=${CC:-gcc}

STAGE="${TMPDIR:-/tmp}/dsh-go-rootd-build-$$"
rm -rf "$STAGE"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/bin" "$STAGE/mcp" "$STAGE/webroot" "$STAGE/src" "$STAGE/skills/aroot" "$STAGE/skills/mcp" "$STAGE/skills/dist"

echo "[1/3] compiling rootd + rootdcli (static)"
$CC -O2 -static -Wall -Wextra -s -o "$STAGE/bin/rootd" src/rootd.c
$CC -O2 -static -Wall -Wextra -s -o "$STAGE/bin/rootdcli" src/rootdcli.c

echo "[2/3] staging module files"
cp client/aroot "$STAGE/bin/aroot"
cp bin/ctl "$STAGE/bin/ctl"
cp mcp/rootd-mcp.mjs "$STAGE/mcp/rootd-mcp.mjs"
cp webroot/index.html webroot/styles.css webroot/app.js "$STAGE/webroot/"
cp module.prop customize.sh post-fs-data.sh service.sh uninstall.sh action.sh README.md LICENSE "$STAGE/"
cp src/rootd.c src/rootdcli.c "$STAGE/src/"
cp skills/aroot/SKILL.md "$STAGE/skills/aroot/SKILL.md"
cp skills/mcp/SKILL.md "$STAGE/skills/mcp/SKILL.md"

# Package the two usage skill packs (top-level folder = skill name).
SKSTAGE="$STAGE/.skillstage"
mkdir -p "$SKSTAGE/dsh-go-rootd-aroot" "$SKSTAGE/dsh-go-rootd-mcp"
cp skills/aroot/SKILL.md "$SKSTAGE/dsh-go-rootd-aroot/SKILL.md"
cp skills/mcp/SKILL.md "$SKSTAGE/dsh-go-rootd-mcp/SKILL.md"
chmod 644 "$SKSTAGE"/*/SKILL.md
( cd "$SKSTAGE" && zip -q -X -r "$STAGE/skills/dist/dsh-go-rootd-aroot.zip" dsh-go-rootd-aroot )
( cd "$SKSTAGE" && zip -q -X -r "$STAGE/skills/dist/dsh-go-rootd-mcp.zip" dsh-go-rootd-mcp )
rm -rf "$SKSTAGE"

chmod 755 "$STAGE/bin/rootd" "$STAGE/bin/rootdcli" "$STAGE/bin/ctl" "$STAGE/bin/aroot" \
          "$STAGE/mcp/rootd-mcp.mjs" "$STAGE"/*.sh
chmod 644 "$STAGE/webroot/index.html" "$STAGE/webroot/styles.css" "$STAGE/webroot/app.js" \
          "$STAGE/module.prop" "$STAGE/README.md" "$STAGE/LICENSE" "$STAGE/src"/*.c \
          "$STAGE/skills/aroot/SKILL.md" "$STAGE/skills/mcp/SKILL.md" "$STAGE/skills/dist"/*.zip

# Keep repo copies of the built binaries up to date (source of truth for git).
cp "$STAGE/bin/rootd" bin/rootd
cp "$STAGE/bin/rootdcli" bin/rootdcli
cp client/aroot bin/aroot

echo "[3/3] zipping"
mkdir -p dist
OUT="dist/dsh-go-rootd-$VERSION.zip"
rm -f "$OUT"
( cd "$STAGE" && zip -r -X "$SRC/$OUT" . >/dev/null )
echo "built $OUT"
ls -l "$OUT"
