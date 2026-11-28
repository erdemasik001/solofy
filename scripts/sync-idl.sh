#!/usr/bin/env bash
# Copies the generated IDL and types into packages/core. Run after `anchor build`.
set -euo pipefail
cd "$(dirname "$0")/.."
cp target/idl/solofy_registry.json packages/core/src/idl/
cp target/types/solofy_registry.ts packages/core/src/idl/
