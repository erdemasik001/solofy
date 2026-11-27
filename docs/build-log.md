# Build log

## STEP 0 — Environment + spike
- Tarih/saat (UTC+3): 2026-11-26 22:42 → 2026-11-27 16:03 (paused overnight and until the deployer was funded)
- Faz: pre-hackathon (2026-11-26: setup, local build, localnet rehearsal, research) + hackathon (2026-11-27 from 16:02: devnet deploy and upgrade, final checks, commit)
- Yapılanlar: git repo and `.gitignore`; installed Solana CLI, AVM, Anchor, solana-verify; generated 5 devnet keypairs plus a program keypair; wrote `examples/target-hello`; verifiable build, determinism and hash-change checks; localnet deploy/upgrade rehearsal (`scripts/spike-lifecycle.sh`); read the hash rule, otter-verify and OtterSec API from source. Details in [spike.md](spike.md).
- Kanıt: executable hash v1 `51234617c053da11c8e4c12f17aa910b0941d564c51159f0d53ea4dff4bb3e67`, v2 `183ac34ed373f8c8fda52919fbf4f8022b3ce9c71adcf4735fb3dc02549a9a94`; on localnet both equal the program hash and the deploy slot moved 38 → 76; on devnet the hash rule reproduces `get-program-hash` for the existing otter-verify program (`c117c361…`). Devnet program `zfexVWH9TJ9hg3XRXRidc4SFKqFg6MrSQAtxjTm3hnD`: deploy tx `2zRXaQfLznqcciaSNhoVMG4jCyLPnzzgMsn2LSeHnZUiaHDRwj9i2iWUrMMpJN9EgKXRJ86eSw3WcmYEGy1TRiVC` (slot 526876297, program hash = executable hash v1), upgrade tx `mAA3rpLkqnwpAkhXMeqqb53GvMouXWiAjAxGDhMDFFRwCm8PjtfAKSDHtMiVrQozftKCB1DrN7eWiWn4LWxAkyH` (slot 526876373, program hash = executable hash v2). No automated tests in this step (0 tests).
- Sabitlenen versiyonlar:

  | Tool | Version |
  |---|---|
  | Anchor CLI / AVM | 1.2.2 |
  | Solana CLI (Agave) | 4.1.2 |
  | solana-verify | 0.5.2 |
  | Build image (Solana 4.1.2) | `sha256:2e0b78f44ee76612e9260c7c988570c5e14de6fbd93e0ab07115ec7054473b4f` |
  | Rust (host) | 1.91.1 |
  | Node / pnpm | 22.23.2 / 12.10.1 |
  | Docker | 29.4.0 (OrbStack) |

  New dependencies (`examples/target-hello` only): `solana-account-info`, `solana-msg`, `solana-program-entrypoint`, `solana-program-error`, `solana-pubkey` — minimal crates for a small native program.
- Açık kalanlar / bilinen sınırlar:
  - All STEP 0 acceptance criteria are met. The devnet airdrop was rate limited; the user funded the deployer manually.
  - The hello program on devnet is currently v2; the committed source is v1.
  - Findings to decide on: SIMD-0500 on the local validator, finalized-commitment lag, otter-verify is on devnet, OtterSec API is mainnet only (see spike.md sections 4–7).
  - The Agave installer added a PATH line to `~/.zprofile`.
