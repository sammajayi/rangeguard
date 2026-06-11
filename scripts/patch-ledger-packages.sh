#!/usr/bin/env bash
# Ensures @ledgerhq ESM packages have a proper type: module declaration.
# tsx handles extensionless imports natively — no need to patch import paths.

set -euo pipefail

PNPM_STORE="node_modules/.pnpm"

if [ ! -d "$PNPM_STORE" ]; then
  echo "No .pnpm store found — skipping ledger package patches"
  exit 0
fi

find "$PNPM_STORE" -path '*/@ledgerhq/*/lib/esm/package.json' | while read -r pkg_json; do
  # Ensure lib/esm/package.json declares ESM type
  if ! grep -q '"type": "module"' "$pkg_json" 2>/dev/null; then
    cat > "$pkg_json" <<- 'JSON'
{"type": "module"}
JSON
  fi
done

echo "Patched @ledgerhq packages for ESM compatibility"
