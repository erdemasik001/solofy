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

## STEP 3 — Registry II: claim + attestation + consensus
- Tarih/saat (UTC+3): 2026-11-28 13:41 → 13:52
- Faz: hackathon
- Yapılanlar: ProgramData validation (`programdata.rs`), `create_claim` with source validation and on-chain `source_hash`, `attest`, the pure consensus rule (`consensus.rs`), Claim and Attestation accounts. Additions approved before coding: (C) `quorum` and `attest_window_slots` are copied into each claim; (D) canonical source inputs (no NUL bytes, non-empty `repo_url`, lowercase 40-hex `commit`, no empty `base_image`). Tests split into `tests/01_registry.ts`, `tests/02_claims.ts`, `tests/helpers.ts`.
  - **Deviation from the PLAN.md signature:** `create_claim` takes `deploy_slot` as an argument. A seed computed from ProgramData inside `#[account(seeds)]` compiled only through a method call, and then Anchor wrote a broken PDA entry into the IDL (`"path": "program_data.deploy_slot_seed(& target_program) ? "`). The program requires the argument to equal the on-chain slot (`DeploySlotMismatch`), so the requester still cannot choose it.
- Kanıt:
  - `anchor test --validator legacy`: **37 passing** (15 lifecycle, 20 claims, 2 skeleton). The suite as committed passed 3 consecutive runs before the platform-tools pin and once after it.
  - `cargo test --workspace`: **9 passed**. The consensus rule is checked for every tally 0..=8 × 0..=8 with quorum 1..=5; `source_hash` is compared with a value computed by Python `hashlib`.
  - Real upgrade: the test deploys `target-hello` with `solana program deploy` and upgrades it. ProgramData slot moved 141 → 148 in the last run with identical program bytes; the old claim rejected the next attestation with `TargetUpgraded`.
  - `ProgramClosed` is tested with a real `solana program close`.
  - `anchor build` and `cargo clippy`: 0 warnings. fmt check, `pnpm -r typecheck`, `pnpm typecheck:anchor`, `pnpm -r test` (0 tests), `pnpm -r build`: exit 0.
  - The first run with the new suite had 3 failures: Mocha ran the claims file first, which created the config the lifecycle suite expects to be absent. Fixed by numbering the files.
  - GitHub Actions on commit `29116a7`: both jobs succeeded; the log shows 9 Rust tests, 37 passing and ProgramData slot 143 → 150, https://github.com/erdemasik001/solofy/actions/runs/46137205862
- Sabitlenen versiyonlar: platform-tools **v1.57** for `cargo build-sbf` (the Anchor 1.2.2 default; closes the STEP 0 open point). New dependency: `solana-sha256-hasher` 3.1 — computes `source_hash` on-chain.
- Açık kalanlar / bilinen sınırlar:
  - Not deployed to devnet; `finalize_claim` and `slash` are STEP 4. The `.so` is 303,600 bytes (devnet rent about 1.54 SOL).
  - The status can change while the window is open (for example Verified → Disputed). A gate that reads only `status` can pass too early; to be decided before STEP 9.
  - `otter_pda` is not hashed; whoever creates a claim first sets it. It is informational only.
  - The first creator also pays the claim rent and appears as `requester`; there is one claim per deployment and source.
  - The program stores `rebuilt_hash` and `onchain_hash` as reported and does not check them against the verdict.

## STEP 4 — Registry III: finalize + slash + devnet deploy
- Tarih/saat (UTC+3): 2026-11-28 14:20 → 14:33
- Faz: hackathon
- Yapılanlar: `finalize_claim` and `slash` (strict minority loses; stake goes to the incinerator; one slash per attestation). Addition approved before coding: (E) `slash_bps` is copied into each claim. Shared test code moved to `tests/fixture.ts` (the STEP 3 suite keeps its 20 tests). `[workspace.metadata.cli]` for solana-verify; `scripts/devnet-setup.ts` (idempotent, refuses any cluster that is not devnet); `deployments/devnet.json`; devnet address in the README. No new dependencies.
- Kanıt:
  - `anchor test --validator legacy`: **46 passing** (15 lifecycle, 20 claims, 9 settlement, 2 skeleton).
  - `cargo test --workspace`: **11 passed**. `anchor build` and clippy: 0 warnings; fmt, typechecks, `pnpm -r test` (0 tests) and `pnpm -r build`: exit 0.
  - Verifiable build from a fresh clone of commit `9dd7d3b` (123 s, 355,360 bytes): executable hash = devnet program hash = `e05efdb52cccd43152bb47a1d37bfbf0ef475e7d16e08344e8f34a5da48e8337`.
  - Devnet deploy tx `PFhAJevdUQ9crKkNXHBfJqap9GPzmNGBJR4gu4Hz9LpeY5u5BqWpXwDLG2z9FMKr564J7w7mCvPUCsCZyPPLGyd`, slot 527213507. initialize_config tx `4QM3SWLaHFQd7t7iPjij6nxf8BG5PgQNNM6RU5yhkHHFwor8LTo6yMRMCfd2Yht41mPWek2mUmevU9cN8aqkGGzu`. Funding and registration txs for the four verifiers are in `deployments/devnet.json`. `solana confirm` reports all 10 as Finalized.
  - The setup script's second run changed nothing. Pointed at mainnet it stops before sending anything. Its first devnet run also stopped: the devnet genesis hash typed into the script was wrong; it was corrected from `solana genesis-hash -u devnet`.
  - GitHub Actions on commit `a5a30cc` (which includes the code of `9dd7d3b`): both jobs succeeded; the log shows 11 Rust tests and 46 passing, https://github.com/erdemasik001/solofy/actions/runs/46140467009
  - Devnet accounts (config, then verifiers a, b, c, evil):

```
$ solana account 7Ago26Emwx8hwChiyw2Qtai8kKh6LjQXk7PyGhyzVY4E -u devnet

Public Key: 7Ago26Emwx8hwChiyw2Qtai8kKh6LjQXk7PyGhyzVY4E
Balance: 0.00103632 SOL
Owner: 7PtiwEYkhaVaXqCX2aGtoeP2Edi9QyL19BCkrE85eNmP
Executable: false
Rent Epoch: 18446744073709551615
Length: 76 (0x4c) bytes
0000:   9b 0c aa e0  1e fa cc 82  50 b4 1b b1  17 38 65 1e   ........P....8e.
0010:   27 de d2 06  bb c3 43 c0  f1 03 a8 77  07 e8 62 08   '.....C....w..b.
0020:   3f 4e 30 3f  8d 44 82 2f  00 65 cd 1d  00 00 00 00   ?N0?.D./.e......
0030:   02 dc 05 00  00 00 00 00  00 b8 0b 00  00 00 00 00   ................
0040:   00 88 13 ee  02 00 00 00  00 00 00 ff                ............


$ solana account 47sbari8acXT8hSj4GhgtXogK9AJF6GUFC1oBKiBTtoC -u devnet

Public Key: 47sbari8acXT8hSj4GhgtXogK9AJF6GUFC1oBKiBTtoC
Balance: 0.50124968 SOL
Owner: 7PtiwEYkhaVaXqCX2aGtoeP2Edi9QyL19BCkrE85eNmP
Executable: false
Rent Epoch: 18446744073709551615
Length: 118 (0x76) bytes
0000:   c3 b1 b9 47  48 3d 4d 70  86 9e 59 79  6a 1f 7c 0c   ...GH=Mp..Yyj.|.
0010:   41 43 f3 2c  1b 85 3f 4c  62 cd 4c ff  c3 71 35 b7   AC.,..?Lb.L..q5.
0020:   07 84 ac f8  20 17 22 24  76 65 72 69  66 69 65 72   .... ."$verifier
0030:   2d 61 00 00  00 00 00 00  00 00 00 00  00 00 00 00   -a..............
0040:   00 00 00 00  00 00 00 00  00 65 cd 1d  00 00 00 00   .........e......
0050:   00 77 a4 6c  1f 00 00 00  00 00 00 00  00 00 00 00   .w.l............
0060:   00 00 00 00  00 00 00 00  00 00 00 00  00 00 00 00   ................
0070:   00 00 00 00  00 ff                                   ......


$ solana account 2gqzZ56rBTMCVDstwJb6PZjAHf27AEdKg8SgWwBHxN5S -u devnet

Public Key: 2gqzZ56rBTMCVDstwJb6PZjAHf27AEdKg8SgWwBHxN5S
Balance: 0.50124968 SOL
Owner: 7PtiwEYkhaVaXqCX2aGtoeP2Edi9QyL19BCkrE85eNmP
Executable: false
Rent Epoch: 18446744073709551615
Length: 118 (0x76) bytes
0000:   c3 b1 b9 47  48 3d 4d 70  e1 58 34 fe  0b 3e f6 37   ...GH=Mp.X4..>.7
0010:   8f 36 96 a5  f5 e9 1d 5c  61 86 c4 2c  b6 d4 66 7c   .6.....\a..,..f|
0020:   23 5b 3f 05  8f 36 f1 d5  76 65 72 69  66 69 65 72   #[?..6..verifier
0030:   2d 62 00 00  00 00 00 00  00 00 00 00  00 00 00 00   -b..............
0040:   00 00 00 00  00 00 00 00  00 65 cd 1d  00 00 00 00   .........e......
0050:   00 80 a4 6c  1f 00 00 00  00 00 00 00  00 00 00 00   ...l............
0060:   00 00 00 00  00 00 00 00  00 00 00 00  00 00 00 00   ................
0070:   00 00 00 00  00 ff                                   ......


$ solana account HAik4s4tSp89bV5E5WHNqcSY88wgRdjmXh1EZJ6SXn16 -u devnet

Public Key: HAik4s4tSp89bV5E5WHNqcSY88wgRdjmXh1EZJ6SXn16
Balance: 0.50124968 SOL
Owner: 7PtiwEYkhaVaXqCX2aGtoeP2Edi9QyL19BCkrE85eNmP
Executable: false
Rent Epoch: 18446744073709551615
Length: 118 (0x76) bytes
0000:   c3 b1 b9 47  48 3d 4d 70  3b dd 36 c7  d2 32 ca a1   ...GH=Mp;.6..2..
0010:   75 e6 17 03  5c 63 90 36  ef 71 ed 4f  9d a8 fa 6c   u...\c.6.q.O...l
0020:   83 60 cd 16  78 4a f6 af  76 65 72 69  66 69 65 72   .`..xJ..verifier
0030:   2d 63 00 00  00 00 00 00  00 00 00 00  00 00 00 00   -c..............
0040:   00 00 00 00  00 00 00 00  00 65 cd 1d  00 00 00 00   .........e......
0050:   00 8c a4 6c  1f 00 00 00  00 00 00 00  00 00 00 00   ...l............
0060:   00 00 00 00  00 00 00 00  00 00 00 00  00 00 00 00   ................
0070:   00 00 00 00  00 ff                                   ......


$ solana account AqfX86S2tqDopaoSxZM3qRmV1VkacyDJodvRgpZBnRKn -u devnet

Public Key: AqfX86S2tqDopaoSxZM3qRmV1VkacyDJodvRgpZBnRKn
Balance: 0.50124968 SOL
Owner: 7PtiwEYkhaVaXqCX2aGtoeP2Edi9QyL19BCkrE85eNmP
Executable: false
Rent Epoch: 18446744073709551615
Length: 118 (0x76) bytes
0000:   c3 b1 b9 47  48 3d 4d 70  bd c8 b2 66  70 51 55 e2   ...GH=Mp...fpQU.
0010:   ec d9 9d 0b  0a 6c 16 93  e7 ca 53 db  25 0f 48 57   .....l....S.%.HW
0020:   27 00 f2 84  b2 11 9b 24  76 65 72 69  66 69 65 72   '......$verifier
0030:   2d 65 76 69  6c 00 00 00  00 00 00 00  00 00 00 00   -evil...........
0040:   00 00 00 00  00 00 00 00  00 65 cd 1d  00 00 00 00   .........e......
0050:   00 94 a4 6c  1f 00 00 00  00 00 00 00  00 00 00 00   ...l............
0060:   00 00 00 00  00 00 00 00  00 00 00 00  00 00 00 00   ................
0070:   00 00 00 00  00 fe                                   ......


```

- Sabitlenen versiyonlar: unchanged.
- Açık kalanlar / bilinen sınırlar:
  - **PLAN.md's "incinerator balance increased" cannot be observed as a balance:** the runtime burns those lamports at the end of the block. The test asserts +250,000,000 lamports in the slash transaction's pre/post balances, and the balance read afterwards is 0.
  - `finalize_claim` and `slash` have not run on devnet yet (STEP 8). Nothing calls them automatically; if nobody calls `slash` before unbonding ends, the stake can be withdrawn.
  - A claim nobody attests to can never be finalized.
  - The deployer is both the program upgrade authority and the config admin: a single key that can change the program and the parameters. All four verifier keys are on one machine.
  - The local test suite now takes about 4 minutes because settlement tests wait for windows to close.

## STEP 5 — Demo targets on devnet
- Tarih/saat (UTC+3): 2026-11-28 15:02 → 15:09
- Faz: hackathon
- Yapılanlar: added `FEE_BPS = 30` to the `target-hello` source (addition F, approved before coding; the program only logs it); created and pushed `demo/tampered` (fee 3000) and `demo/upgrade-v2` (version 2), each one line away from the clean commit and not to be merged; built every binary with `solana-verify` from its own fresh GitHub clone; deployed three targets; recorded them and the expected hashes in `deployments/devnet.json`; documented them in the README. No new dependencies.
- Kanıt:
  - Commits: clean `ff705f0d554663cc180a7dee3e77265e50fb09b7`, tampered `1918a3c17f013fbc96425676603e87a18af1e3de`, upgrade `ee95c95da8d7d359f31cafee22b56b64b83f8b1e`.
  - Expected hash table (executable hash from the clean-clone build; program hash from `solana-verify get-program-hash` on devnet):

  | Target | Program id | On-chain program hash | Hash of the claimed source (`ff705f0`) | Expected |
  |---|---|---|---|---|
  | honest | `7muHszZdG7ALftGkfVckTa9FXCLS1og1noRGfk2xTQca` | `3031887b5fe4cc4e832de9e2f1bbabdf958cd21c1772069df64b9614c74a0b49` | same | Match |
  | tampered | `BfvfhvyeMZ3RnAn8VXgW5gxE1b2UmQDdnXSa7TrU9TsA` | `fd518b009e7bf560183d32c8418fa9b6c970d49da37922f82d6423245e7f698b` | `3031887b…` (**differs**) | Mismatch |
  | upgrade | `2FxGarvX1NKA9qbyRzsT2Cu2BPg9jzPgaFGqjkS8AQ9K` | `3031887b5fe4cc4e832de9e2f1bbabdf958cd21c1772069df64b9614c74a0b49` | same | Match until upgraded |

  - Pending upgrade binary (`ee95c95`): executable hash `941e897123fbc30a5fe5caccb9be3854e02464f7ff1153fbe2ebfeb9cb9e7f7d`. Not applied.
  - Two builds of `ff705f0` in separate clones are byte-identical; honest and upgrade were each deployed from a different one.
  - Deploy txs (all Finalized): honest `4cEsf3E9VezjwutD44WTJ7BD546tLWSqfsLJ5BhNLSLfnah9pzzcNwgR3L2VUxizCsdgfsXawBZrTCsQXdHm5Pt7` (slot 527221513), tampered `35X6DCdP7EVQJAfheSyyCdguWLrtiJJQygtoyVdBmefCVbALE9YRtW9EZSyJNPRKRTrDatUyK1Gr5YH2pPtZ4uZb` (slot 527221591), upgrade `9YJk2sQyxW8u3FQBEYzJAoct7Da5EJwJfderp7V4ibGmkbPeanVwS6Eiq7zEmGqWVSKD7wrMQBagEHSkqobDNSo` (slot 527221668). Cost: 10.29 → 9.98 SOL.
  - `anchor test --validator legacy`: **46 passing**; `cargo test --workspace`: **11 passed**; typechecks: exit 0.
  - The first build attempt failed: `solana-verify build` needs an **absolute** mount directory (a relative one is read as a Docker volume name). STEP 7 must pass absolute paths.
  - GitHub Actions on commit `758bdbb`: both jobs succeeded; the log shows 11 Rust tests and 46 passing, https://github.com/erdemasik001/solofy/actions/runs/46143278788
- Sabitlenen versiyonlar: unchanged.
- Açık kalanlar / bilinen sınırlar:
  - No claim was opened for these targets; the "expected verdict" column is not yet an attestation.
  - The upgrade is applied in STEP 8. Its authority, like the other targets', is the deployer key. Whether to make the honest target immutable is deferred to STEP 10B.
  - STEP 10B's source diff needs the second commit, which no claim contains; `targets.tampered.builtFromCommit` records it off-chain.
  - The old STEP 0 program `zfexVWH9…` is still on devnet and is not one of the demo targets.

## STEP 6 — packages/core
- Tarih/saat (UTC+3): 2026-11-28 15:15 → 15:30
- Faz: hackathon
- Yapılanlar: `packages/core`: IDL-driven registry client and account types, PDA helpers and source hash, `computeProgramHash` (slot, authority and hash from one ProgramData response), `computeVerdict` with the default trusted list, otter-verify PDA reader, OtterSec client, "read it yourself" JSON-RPC and curl builder. Committed IDL with `scripts/sync-idl.sh` and a CI freshness check; devnet fixtures with `scripts/capture-core-fixtures.py`. Addition G (approved before coding): outside mainnet OtterSec is never queried and the answer is `unknown` / `mainnet_only`.
  - `computeVerdict(claim, attestations, trustedSet)` takes no `config` argument, unlike PLAN.md: the quorum is the claim's own copy. Why the client verdict can differ from the on-chain status is documented in `src/verdict.ts`.
  - otter-verify: no IDL could be fetched on-chain, so a minimal account-only IDL was written from its source.
- Kanıt:
  - `pnpm -r test`: **38 passed** (core, offline; see the last point below for the 38th). The program hash tests use real devnet ProgramData bytes of the three targets, with the `solana-verify get-program-hash` output stored in each fixture.
  - `pnpm --filter @solofy/core test:devnet`: **9 passed**. Live, core and the CLI agree for honest `3031887b…`, tampered `fd518b00…`, upgrade `3031887b…` and the registry `e05efdb5…`. The curl commands ran against devnet; OtterSec was not called for devnet and answered `verified` for otter-verify on mainnet.
  - `anchor test --validator legacy`: **51 passing**, 5 of them core against real localnet claims and attestations (fetch and decode, PDAs, client verdict, hash, running the curl commands).
  - `cargo test --workspace`: **11 passed**. clippy, typechecks and `pnpm -r build`: exit 0. `scripts/check-idl.py` passes, and fails on a deliberately stale copy.
  - Two mistakes caught on the way: the otter discriminator first typed into the IDL was wrong (the unit tests failed; it is now computed with sha256 and equals a real account's bytes). Installing `@types/bn.js` for core made Anchor's types resolve instead of being `any`, which exposed loose typing in `tests/fixture.ts`; fixed with types only, no assertion changed.
  - The first CI run for `6f7e560` **failed** at the new IDL check: the program id also appears as the fixed address of `initialize_config`'s `program` account, and CI builds with throwaway ids. The same oversight was in core, where `Registry` with a custom program id kept the old address on that account. Both now replace every occurrence (one added unit test, **38 passed**). The CI Anchor job was then simulated in a clean copy with throwaway keys before pushing: IDL check ok, 51 passing.
  - GitHub Actions on commit `c3acb48`: both jobs succeeded; the log shows 11 Rust tests, the IDL check and 51 passing, https://github.com/erdemasik001/solofy/actions/runs/46145675660
- Sabitlenen versiyonlar: unchanged. New dependencies of `packages/core`:
  - `@anchor-lang/core` 1.2.2: account coder and program client from the IDL.
  - `@solana/web3.js` 1.99.0: RPC and public keys.
  - `bn.js`, `@types/bn.js`: integer type of Anchor's API.
  - `buffer`: `Buffer` for Anchor's coder in the browser.
- Açık kalanlar / bilinen sınırlar:
  - Not yet tried in a browser bundle (STEP 10).
  - No claim exists on devnet yet, so claim and attestation decoding is verified on localnet only; the devnet curl test uses the config account in place of a claim.
  - otter-verify has no PDA for the demo targets; the reader returns an empty list for them. Any signer can publish such a PDA.
  - `getProgramAccounts` calls may be limited by public RPC endpoints.
  - `computeRiskFacts` belongs to STEP 10B and is not here.

## STEP 7 — packages/verifier (node)
- Tarih/saat (UTC+3): 2026-11-28 16:01 → 23:58 (paused by the user from 16:20 to 23:18)
- Faz: hackathon
- Yapılanlar: verifier node (config, watcher with subscription and 30 s polling, one-at-a-time queue, git + `solana-verify` build engine, attest, heartbeat every 2 min, JSON logs, graceful shutdown, evil mode), `scripts/create-claim.ts`, Dockerfile, `.dockerignore`, README with security notes. Approved additions: (H) a claim's `base_image` is refused unless pinned by digest in `VERIFIER_BASE_IMAGE_ALLOWLIST`, empty by default, because whoever picks the build image decides the binary; (I) `BuildFailed` is attested only when the compiler rejected the source, and infrastructure trouble casts no vote; (J) these devnet claims use commit `222e9b8`, whose `examples/target-hello` is identical to `ff705f0`, so the demo claims stay unused.
  - The watcher votes on any claim that is not finalized and has an open window, not only on `Pending` ones as PLAN.md words it; otherwise nobody could vote after two matches.
  - `confirmOverHttp` added to core: used by the verifier and the tests.
- Kanıt:
  - Devnet, verifier-a, real builds from GitHub (logs: 12 s and 10 s per build):
    - honest, claim `3mGMXZUBnYSTfbbzM6rkfsMEY7Ww2f5Je7pdjkGMLXEB`: **Match**, tx `24eB6Sidwq1otgWQsUHAd9bfteNTBxQ4bzHkyKiu22HzzAJLNw34aW6TnZcziLh2zbc1RuKcTHCfVftTALgKpMcz`
    - tampered, claim `De4stt8CxHbaQNEogYFHjPCYtij2yPpindSnKLCmRjnw`: **Mismatch** (rebuilt `3031887b…`, on-chain `fd518b00…`), tx `3AgMnLVZbzLzVWfhupiaBVe8qQ3DZwsUewQcJGq2cpkYMTGztLDJr5HqTDsTLJvNX2HQzDTyTLBwNn3Y9QC4Fa2c`
    - non-allowlisted repository, claim `BkU5Bn54MHKGKnJKM7aoc1r6eDWmKVjfj9qywS5T8Xu8`: logged `claim_skipped` / `repository_not_allowlisted`; no build, no attestation on-chain
    - heartbeat tx `4TixSNVVDbUKD4fSnG2Dc5XHZpXcf1cnLixyyFmLC1VvoqYxTmgCTwVpq2UDMRZfzJFgnq2XZjcsHpUvrA4sTATF`. All six transactions are Finalized; attestations re-read from the chain with core. On SIGTERM the node logged `stopped` and left no container or work directory.
  - Tests: verifier unit **50 passed**, core unit **43 passed**, `anchor test --validator legacy` **56 passing** (5 run the node against the local registry with a fake build engine), `cargo test` 11 passed. Both CI jobs were simulated in a clean copy before pushing.
  - **Build containers leak without cleanup:** measured with real Docker, `solana-verify build` leaves its container running after a compile error and after SIGINT (it removes it on success). The node removes containers whose mount source is exactly its job directory. Verified with real Docker for a compile error and for an abort, with an unrelated container left running.
  - `docker build` succeeds (159 MB, arm64). The image contains no keys or `.env`; a build run from inside the container through a sibling container produced `3031887b…`.
  - Problems found and fixed on the way: in three local runs, transactions were reported unconfirmed after 2–5 minutes. Checked on one of them: the transaction had executed successfully, so the WebSocket confirmation was lost; the cause of that is **not known** (WebSocket library versions had not changed since STEP 6). Confirmation now polls `getSignatureStatuses`; the next two full runs had no timeouts. The CI TypeScript job would have failed because the verifier type-checks against core's build output; core is now built first.
  - GitHub Actions on commit `6f14db2`: both jobs succeeded; the log shows core 43 passed, verifier 50 passed, 11 Rust tests and 56 passing, https://github.com/erdemasik001/solofy/actions/runs/46189184041
- Sabitlenen versiyonlar: unchanged. Verifier image: `node:22-bookworm-slim`, `docker:29-cli`, `rust:1.89-bookworm`, solana-verify 0.5.2. New dependencies of `packages/verifier`: `@solofy/core`, `@anchor-lang/core`, `@solana/web3.js` (already used by core).
- Açık kalanlar / bilinen sınırlar:
  - A build has network access and is not sandboxed beyond Docker's defaults; the repository allowlist is the protection. Build scripts could download code.
  - If the node is killed with SIGKILL during a build, the container stays.
  - The Docker image was not run as a live verifier against devnet; the Docker socket gives the container root-equivalent access to the host.
  - A commit or library that does not exist casts no vote (retried 3 times), so such claims stay `Pending`.
  - Evil mode has run only on localnet.
  - The three claims above stay on devnet unfinalized; the non-allowlisted one can never be finalized unless someone attests to it.
