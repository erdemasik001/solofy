#!/usr/bin/env bash
# Copies the local program keypairs (gitignored) to where Anchor expects them.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target/deploy
for p in solofy_registry solofy_demo_vault; do
  cp "keys/$p-keypair.json" "target/deploy/$p-keypair.json"
done
