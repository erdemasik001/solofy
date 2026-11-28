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

## STEP 1 — Repository skeleton
- Tarih/saat (UTC+3): 2026-11-27 20:35 → 20:40
- Faz: hackathon
- Yapılanlar: Anchor workspace with empty `solofy_registry` and `solofy_demo_vault`; empty `crates/solofy_gate`; pnpm workspace (`packages/core`, `packages/verifier`, `apps/web`) in strict mode; `.gitignore`, `.env.example`, MIT `LICENSE`, README skeleton, `docs/architecture.md`; `scripts/sync-program-keys.sh`; GitHub Actions workflow. Also on 2026-11-27: created the public repo https://github.com/erdemasik001/solofy and pushed STEP 0.
- Kanıt:
  - `anchor build`: exit 0, no warnings.
  - `anchor test --validator legacy`: **2 passing** (both skeleton programs are deployed and executable).
  - `pnpm -r typecheck` and `pnpm typecheck:anchor`: exit 0. `pnpm -r build`: exit 0.
  - `pnpm -r test`: exit 0, **0 tests** (the package suites are intentionally empty).
  - `cargo test --workspace`: exit 0, 0 tests.
  - On Anchor's local validator `solana feature status B8JJ…` shows `inactive`, and a manual deploy of the sBPF v0 `target-hello` succeeds.
  - `examples/target-hello` still builds to `51234617c053da11c8e4c12f17aa910b0941d564c51159f0d53ea4dff4bb3e67`.
  - The CI Anchor job was simulated in a clean copy with throwaway keys (`anchor keys sync` → build → 2 passing).
  - GitHub Actions on commit `35ee5ae`: `typescript` (15 s) and `anchor` (about 6.5 min, no cache) both succeeded, https://github.com/erdemasik001/solofy/actions/runs/46043661959
- Sabitlenen versiyonlar: unchanged from STEP 0. Added by the scaffold: Rust 1.89.0 (`rust-toolchain.toml`, from the Anchor 1.2.2 template). Local program ids (not deployed to devnet): registry `7PtiwEYkhaVaXqCX2aGtoeP2Edi9QyL19BCkrE85eNmP`, demo vault `MnxWNwwRBxmEpgXeByo9EzBgyUFFmQbACgKBzFQDuNv`.
  - New dependencies:
    - `anchor-lang` 1.2.2: on-chain framework.
    - `@anchor-lang/core` 1.2.2: Anchor TS client used by the tests.
    - `typescript`, `@types/node`: strict type checking.
    - `mocha`, `ts-mocha`, `ts-node`, `chai` and their types: Anchor TS tests.
    - `vitest`: test runner for the TS packages.
    - `vite`, `@vitejs/plugin-react`, `react`, `react-dom` and their types: static web app.
- Açık kalanlar / bilinen sınırlar:
  - Sorofy and Arkify links are missing from the README ("link to be added").
  - Tests run on `solana-test-validator` (`--validator legacy`), not Surfpool, which is not installed. SIMD-0500 is deactivated in `Anchor.toml`.
  - Program keypairs stay in `keys/`; on a fresh clone `anchor keys sync` rewrites the program ids locally.
  - `bufferutil` and `utf-8-validate` install scripts are disabled; `pnpm peers check` reports an unmet optional `utf-8-validate` peer for `ws@7`.

## STEP 2 — Registry I: config + verifier lifecycle
- Tarih/saat (UTC+3): 2026-11-28 13:34 → 13:38
- Faz: hackathon
- Yapılanlar: `initialize_config`, `update_config`, `register_verifier`, `add_stake`, `heartbeat`, `request_unstake`, `withdraw_stake` with the Config and Verifier accounts and an error enum. Two additions beyond PLAN.md, approved by the user before coding: (A) only the program's upgrade authority may call `initialize_config`; (B) config requires `unbonding_slots >= 2 * attest_window_slots`. Also parameter validation, `[test] upgradeable = true`, a `cargo test` step in CI, README and architecture updates. No new dependencies.
- Kanıt:
  - `anchor test --validator legacy`: **17 passing** (15 registry + 2 skeleton), 3 consecutive runs.
  - `cargo test --workspace`: **2 passed** (config validation).
  - `anchor build` and `cargo clippy --workspace --all-targets`: 0 warnings. `cargo fmt --check`, `pnpm -r typecheck`, `pnpm typecheck:anchor`, `pnpm -r test` (0 tests): exit 0.
  - Stake accounting is checked to the lamport: after register and add_stake the PDA holds exactly rent-exempt + stake; withdraw raises the authority balance by exactly the stake and leaves exactly the rent-exempt minimum.
  - The first test run had 2 failures caused by the tests: transactions were confirmed at `processed` and read at `confirmed`. The test provider now uses `confirmed` for both; no assertion changed.
  - GitHub Actions on commit `c81c4aa`: both jobs succeeded; the log shows 17 passing and 2 Rust tests passed, https://github.com/erdemasik001/solofy/actions/runs/46136107407
- Sabitlenen versiyonlar: unchanged.
- Açık kalanlar / bilinen sınırlar:
  - Not deployed to devnet (STEP 4). The `.so` is 229,352 bytes now; devnet rent for it is about 1.17 SOL.
  - Tests use `attest_window_slots = 5` and `unbonding_slots = 20` so they can wait the periods out.
  - (B) narrows the slash-evasion window but does not close it: if nobody calls `slash` before unbonding ends, the stake can be withdrawn.
  - `update_config` applies immediately, including to verifiers already unbonding (withdraw reads the current `unbonding_slots`).
  - An exited verifier's rent is never reclaimed, and that authority cannot register again.
  - `BelowRentExempt` is a defensive check that no test can reach through the public instructions.
