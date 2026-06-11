#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BUILD_DIR=$(mktemp -d)
trap 'rm -rf "$BUILD_DIR"' EXIT

TAG=1.22.1

echo "[*] Cloning Ledger Ethereum app (tag $TAG)..."
git clone --depth 1 --branch "$TAG" https://github.com/LedgerHQ/app-ethereum.git "$BUILD_DIR/app-ethereum"

echo "[*] Initialising submodules..."
cd "$BUILD_DIR/app-ethereum" && git submodule update --init --recursive

echo "[*] Patching ui_nbgl.h to include glyphs.h for NBGL icon symbols..."
cd "$BUILD_DIR/app-ethereum"
patch -p1 << 'EOF'
--- a/src/nbgl/ui_nbgl.h
+++ b/src/nbgl/ui_nbgl.h
@@ -1,5 +1,6 @@
 #pragma once

+#include "glyphs.h"
 #include "nbgl_use_case.h"
 #include "shared_context.h"

EOF

TARGET=nanos2

echo "[*] Building .elf for $TARGET with Ledger App Builder..."
docker run --rm \
  -v "$BUILD_DIR/app-ethereum:/app/app-ethereum" \
  ghcr.io/ledgerhq/ledger-app-builder/ledger-app-dev-tools:latest \
  bash -c "
    set -euo pipefail
    cd /app/app-ethereum
    make clean
    make TARGET=$TARGET
  "

mkdir -p "$SCRIPT_DIR/apps"
cp "$BUILD_DIR/app-ethereum/bin/app.elf" "$SCRIPT_DIR/apps/eth_$TARGET.elf"

echo "[✓] Built apps/eth_$TARGET.elf"
