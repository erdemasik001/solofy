#!/usr/bin/env bash
# Builds the program that the localnet tests deploy and upgrade. This is a plain host build for
# tests only; verifiable builds of demo targets go through `solana-verify build`.
set -euo pipefail
cd "$(dirname "$0")/.."
# Same platform-tools as `anchor build` (Anchor 1.2.2 default); the Solana CLI default is older and
# switching between the two reinstalls the toolchain every time.
cargo build-sbf --tools-version v1.57 --manifest-path examples/target-hello/program/Cargo.toml \
  --sbf-out-dir "$PWD/target/test-programs"
