# STEP 0 spike

Measured on 2026-11-26 (UTC+3), macOS 26.6.2, Apple M5 Pro (arm64), 24 GB RAM, Docker 29.4.0 (OrbStack).

Local work and research were done on 2026-11-26; the devnet deploy and upgrade on 2026-11-27, after the
deployer was funded manually.

## 1. Versions and installation

| Tool | Version | Source of the pin |
|---|---|---|
| Anchor CLI / AVM | 1.2.2 | latest stable 1.x release (`gh api repos/solana-foundation/anchor/releases`; the repo now resolves to `otter-sec/anchor`) |
| Solana CLI (Agave) | 4.1.2 | "Recommended Solana Version" in the Anchor 1.2.2 release notes |
| solana-verify | 0.5.2 (`f8cfe2f`) | latest tagged release |
| Host `cargo-build-sbf` | 4.1.0, platform-tools v1.54 | shipped with Solana CLI 4.1.2 |
| Build image | `solanafoundation/solana-verifiable-build@sha256:2e0b78f44ee76612e9260c7c988570c5e14de6fbd93e0ab07115ec7054473b4f` | `IMAGE_MAP` entry for 4.1.2 (`src/image_config.rs:294`) |
| Rust (host) / Node / pnpm | 1.91.1 / 22.23.2 / 12.10.1 | already installed |

```bash
sh -c "$(curl -sSfL https://release.anza.xyz/v4.1.2/install)"
cargo install --git https://github.com/otter-sec/anchor --tag v1.2.2 avm --locked
avm install 1.2.2 && avm use 1.2.2
cargo install solana-verify --version 0.5.2 --locked
```

Resolved in STEP 3: `anchor build` defaults to platform-tools v1.57, while the host `cargo-build-sbf`
from Solana CLI 4.1.2 defaults to v1.54. `scripts/build-test-target.sh` passes v1.57.

The global Solana CLI config on this machine points to **mainnet**. It was left untouched; every
network command passes `-u` and `-k` explicitly.

## 2. Devnet keypairs and funding

Generated with `solana-keygen new --no-bip39-passphrase` into `keys/` (gitignored).

| Name | Address |
|---|---|
| deployer | `6S2uTQMZArbw4AahUqnZwV9vPR3xRx4SJiyRvBDykpSr` |
| verifier-a | `A4VgF7RHDQQ4HQ7n4gffrKKAsjTFD4vGpy3nodUM5FZm` |
| verifier-b | `GAek5VhiX9skyiXEF5Ugekhd8sw7spzrDHESdqotn5Up` |
| verifier-c | `52ghRWAbRK29aUi4CGa3SJmz76XPW9qS88Zbpn7Drp1k` |
| verifier-evil | `DmqZ2e1DuVDouKSCV4dzpFWErfZfnjezTaeHuUi4VoHV` |

`solana airdrop <n> <deployer> -u devnet` with n = 5, 2, 1, 0.5 and 1 again, all failed with
`Error: airdrop request failed. This can happen when the rate limit is reached.` Balance: `0 SOL`.
No alternative faucet was used by the agent. On 2026-11-27 the user funded the deployer manually
(5 SOL, tx `3XPjh4p5Kurg7Kw2gZwHZwEDpezpREoCjiLvuZJ2wjDKbawQbpoZ18YLVFVqXFoZoAwvCJXXMTubcZt47LU7VoYg`).

## 3. Verifiable build of `examples/target-hello`

Native program, no Anchor. The image is selected through `[workspace.metadata.cli] solana = "4.1.2"`.

```bash
cd examples/target-hello && solana-verify build --library-name target_hello
```

| Measurement | Result |
|---|---|
| First build, including image pull | 33 s |
| Clean rebuild (`rm -rf target`), image cached | 8 s, byte-identical `.so` (`cmp`) |
| Image size | 4.9 GB (`docker images`); `docker image inspect` reports 1,260,822,444 bytes |
| Binary | 19,528 bytes, ELF `e_flags` = 0 (sBPF v0) |
| Executable hash, v1 | `51234617c053da11c8e4c12f17aa910b0941d564c51159f0d53ea4dff4bb3e67` |
| Executable hash, v2 (`GREETING_VERSION` 1 → 2) | `183ac34ed373f8c8fda52919fbf4f8022b3ce9c71adcf4735fb3dc02549a9a94` |

- Changing one constant changes the hash. The source was reverted to `1` afterwards.
- The image is `linux/amd64` and runs under emulation on arm64 (Docker prints a platform warning).
  It works; this small program is not representative of build time for a large Anchor program.
- Devnet program id: `zfexVWH9TJ9hg3XRXRidc4SFKqFg6MrSQAtxjTm3hnD` (`keys/target-hello-program.json`).
- After the devnet run, OrbStack had stopped; once restarted, a clean build of the committed source
  again gave `51234617…`.

## 4. Hash rule and upgrade behaviour

### Rule (solana-verify 0.5.2, `src/main.rs`)

1. `get_binary_hash` (`:768-778`): strip **all trailing zero bytes**, then SHA-256, hex.
2. `get_file_hash` (`:780-786`): the rule applied to the whole `.so` file.
3. `get_program_hash` (`:796-862`), loader-v3: take the ProgramData account, drop the first
   `size_of_programdata_metadata()` = **45 bytes** (`:824`), apply the rule. Legacy loaders v1/v2
   hash the program account data directly. Any other owner is an error.

ProgramData header as observed in raw account bytes: `u32` enum tag (3) at 0..4, `u64` deploy slot
at 4..12, authority option tag at 12, authority pubkey at 13..45, ELF magic at 45.

`shasum -a 256` of the v1 file differs from its executable hash (`c2d8d49a…` vs `51234617…`), while
an independent trim-then-hash gives the CLI value:

```bash
python3 -I -c 'import sys,hashlib;print(hashlib.sha256(open(sys.argv[1],"rb").read().rstrip(b"\0")).hexdigest())' v1.so
# 51234617c053da11c8e4c12f17aa910b0941d564c51159f0d53ea4dff4bb3e67
```

### Cross-check on real devnet data (an existing program, not ours)

For `verifycLy8mB96wd9wqq3WDXQwM4oU6r42Th37Db9fC`, all of these returned
`c117c3610fca94c5be64eed41e4f2f6783a38b493b245207f3d7e3d7a63ae8e0`:

- `solana-verify -u https://api.devnet.solana.com get-program-hash <id>`
- the same command against mainnet-beta
- independent `sha256(programdata[45:].rstrip(b"\0"))` over devnet account `GfDVhTJnKy42h1MojVP5r7qYVNU3gCXbq6vMcHQCSJwJ`

### Lifecycle on **devnet**

```bash
scripts/spike-lifecycle.sh https://api.devnet.solana.com v1.so v2.so keys/target-hello-program.json keys/deployer.json
```

Output (blank lines removed):

```
executable-hash v1: 51234617c053da11c8e4c12f17aa910b0941d564c51159f0d53ea4dff4bb3e67
executable-hash v2: 183ac34ed373f8c8fda52919fbf4f8022b3ce9c71adcf4735fb3dc02549a9a94
== deploy v1
Program Id: zfexVWH9TJ9hg3XRXRidc4SFKqFg6MrSQAtxjTm3hnD
Signature: 2zRXaQfLznqcciaSNhoVMG4jCyLPnzzgMsn2LSeHnZUiaHDRwj9i2iWUrMMpJN9EgKXRJ86eSw3WcmYEGy1TRiVC
Program Id: zfexVWH9TJ9hg3XRXRidc4SFKqFg6MrSQAtxjTm3hnD
Owner: BPFLoaderUpgradeab1e11111111111111111111111
ProgramData Address: 7P9qE6Gi6gY6MFT14DpuKHTKRepTFSYxSi2avhDEttee
Authority: 6S2uTQMZArbw4AahUqnZwV9vPR3xRx4SJiyRvBDykpSr
Last Deployed In Slot: 526876297
Data Length: 19528 (0x4c48) bytes
Balance: 0.10008108 SOL
raw: len 19573 enum_tag 3 slot 526876297 authority_option 1 bytes[45:49] b'\x7fELF'
program-hash: 51234617c053da11c8e4c12f17aa910b0941d564c51159f0d53ea4dff4bb3e67
== upgrade to v2
Program Id: zfexVWH9TJ9hg3XRXRidc4SFKqFg6MrSQAtxjTm3hnD
Signature: mAA3rpLkqnwpAkhXMeqqb53GvMouXWiAjAxGDhMDFFRwCm8PjtfAKSDHtMiVrQozftKCB1DrN7eWiWn4LWxAkyH
immediately after upgrade: 183ac34ed373f8c8fda52919fbf4f8022b3ce9c71adcf4735fb3dc02549a9a94
Program Id: zfexVWH9TJ9hg3XRXRidc4SFKqFg6MrSQAtxjTm3hnD
Owner: BPFLoaderUpgradeab1e11111111111111111111111
ProgramData Address: 7P9qE6Gi6gY6MFT14DpuKHTKRepTFSYxSi2avhDEttee
Authority: 6S2uTQMZArbw4AahUqnZwV9vPR3xRx4SJiyRvBDykpSr
Last Deployed In Slot: 526876373
Data Length: 19528 (0x4c48) bytes
Balance: 0.10008108 SOL
raw: len 19573 enum_tag 3 slot 526876373 authority_option 1 bytes[45:49] b'\x7fELF'
program-hash: 183ac34ed373f8c8fda52919fbf4f8022b3ce9c71adcf4735fb3dc02549a9a94
```

| | deploy v1 | upgrade to v2 |
|---|---|---|
| Block time (UTC+3) | 2026-11-27 16:02:15 | 2026-11-27 16:02:33 |
| ProgramData slot | 526876297 | 526876373 |
| executable hash | `51234617c053da11c8e4c12f17aa910b0941d564c51159f0d53ea4dff4bb3e67` | `183ac34ed373f8c8fda52919fbf4f8022b3ce9c71adcf4735fb3dc02549a9a94` |
| program hash | identical | identical |
| Transaction | [2zRXaQfL…](https://explorer.solana.com/tx/2zRXaQfLznqcciaSNhoVMG4jCyLPnzzgMsn2LSeHnZUiaHDRwj9i2iWUrMMpJN9EgKXRJ86eSw3WcmYEGy1TRiVC?cluster=devnet) | [mAA3rpLk…](https://explorer.solana.com/tx/mAA3rpLkqnwpAkhXMeqqb53GvMouXWiAjAxGDhMDFFRwCm8PjtfAKSDHtMiVrQozftKCB1DrN7eWiWn4LWxAkyH?cluster=devnet) |

Program: [`zfexVWH9…`](https://explorer.solana.com/address/zfexVWH9TJ9hg3XRXRidc4SFKqFg6MrSQAtxjTm3hnD?cluster=devnet),
ProgramData `7P9qE6Gi6gY6MFT14DpuKHTKRepTFSYxSi2avhDEttee`, upgrade authority = deployer.
`solana confirm -v` reports both transactions `Ok` and `Finalized`. **The program on devnet is currently
v2**, while the committed source is v1.

### Lifecycle on **localnet** (rehearsal)

```bash
solana-test-validator --reset --deactivate-feature B8JJXCy5amZyWG9r7EnUYLwzXSXTxG7GZ1qZ1qggo83g
scripts/spike-lifecycle.sh http://127.0.0.1:8899 v1.so v2.so keys/target-hello-program.json keys/deployer.json
```

| | deploy v1 | upgrade to v2 |
|---|---|---|
| Last Deployed In Slot | 38 | 76 |
| Program hash | `51234617…` = executable hash v1 | `183ac34e…` = executable hash v2 |
| Signature (localnet) | `3XJ7NYwcK5saotaJQe7boLc6sxvYSyAfKacNzaTAgUW9x9WBTUxB6sTtFdkiWG45SuixgXQLz9L5rU8rB36DK75L` | `3fpeVDKHcJFGtoZk3PnxRQ6TjnBkER5CGEq4euu6tY8XQycQ2bCQhDEZYPymegugkxkgFzWShkvmRHavJ14gpx5z` |

ProgramData address and length (19,528 bytes of data, 19,573 raw) did not change.

### Finding A: the local validator rejects our binaries by default

With default settings the deploy failed with `Detected sbpf_version required by the executable which
are not enabled`. `solana-test-validator` activates all features, including SIMD-0500 ("Disable
deployment of SBPF v0, v1 and v2 programs"). `solana feature status` shows it **inactive** on both
devnet and mainnet-beta. Local tests that deploy a v0 binary (STEP 3) must deactivate this feature.
Whether `anchor test` in 1.2.2 behaves the same way is not yet tested.

### Finding B: hash reads lag behind an upgrade

On localnet, immediately after the upgrade, `get-program-hash` still returned the **v1** hash; it returned v2 once
the finalized slot passed the deploy slot. Right after the first deploy it reported "not deployed"
for the same reason. The immediate read in the devnet run already returned v2, so the lag is timing
dependent. Consequence for `computeProgramHash` and the verifier node: read the deploy slot
and the program bytes from **one** `getAccountInfo` response, so a hash is never paired with a slot
from a different deployment.

### Deploy cost

`solana rent 19573 -u devnet` → `0.10008108 SOL`. Deploy plus one upgrade cost 0.1011492 SOL in total
(balance 5 → 4.8988508 SOL).

## 5. otter-verify

Source: `otter-sec/otter-verify` @ `3d66225`, `programs/otter-verify/src/lib.rs`.

- **PDA seeds** (`:93-96`): `["otter_verify", signer, program_id]`. Matches `solana-verify`
  `src/solana_program.rs:413-414`. There is one PDA per (signer, program), so a reader must know or
  choose which signer to trust.
- **Layout** (`:128-138`): 8-byte Anchor discriminator, `address: Pubkey`, `signer: Pubkey`,
  `version: String`, `git_url: String`, `commit: String`, `args: Vec<String>`, `deploy_slot: u64`,
  `bump: u8`.
- `deploy_slot` is copied from instruction parameters (`:38`, `:55`) and is not checked against
  ProgramData. **It must not be trusted.**
- `library_name`, `mount_path` and similar are not fields; they are CLI flags inside `args`.
- **Deployed on devnet: yes.** Same program id and ProgramData address as mainnet, last deployed in
  devnet slot 352652195 (mainnet 294017967). The devnet bytes hash to the same value as mainnet.

`getProgramAccounts` on devnet returned 462 accounts, all with the `BuildParams` discriminator.
One decoded sample, consumed exactly (267 of 267 bytes):

```
1nXvCGCKWhpysGew8G4h4hjY6s3fKSaymHUYymaWNK7
version 0.4.2 | git_url https://github.com/smartcontractkit/chainlink-ccip
commit f93a56f0edc533b3a50c07f55182753b4c4b5b69
args ['--mount-path','chains/solana/contracts','--library-name','fee_quoter'] | deploy_slot 369706340 | bump 255
```

**Contradiction with PLAN.md:** the "not on devnet → mainnet-read only" fallback is not needed. The
otter PDA reader can work directly on devnet.

## 6. OtterSec verify API

Source: `otter-sec/solana-verified-programs-api` @ `d2c2ba9`, `src/api/routes.rs`. Base URL
`https://verify.osec.io` (`solana-verify` `src/api/client.rs`).

| Public read endpoint | Returns |
|---|---|
| `GET /status/{program}` | `is_verified`, `message`, `on_chain_hash`, `executable_hash`, `repo_url`, `commit`, `last_verified_at`, `is_frozen`, `is_closed` |
| `GET /status-all/{program}` | one entry per signer |
| `GET /job/{id}`, `GET /logs/{build_id}` | build job and logs |
| `GET /verified-programs[/{page}]`, `/verified-programs-status`, `/resolve-hash/{hash}` | listings and lookup |

Read routes allow CORS `GET` (`routes.rs`, `cors(Method::GET)`).

**Devnet is not supported.** The service runs against a single configured RPC (`src/config.rs:11`),
its API docs say mainnet (`src/api/handlers/index.rs:575,706`), and the CLI refuses remote jobs
unless the genesis hash is mainnet's (`src/api/client.rs:92-104`).

Live probe with `HnbLDGALwWtMHYFYrcCwz5vHAtWXcnZKT6iKBibZvyiP` (executable on devnet, absent on
mainnet; devnet hash `3cfd9dae…`):

```
GET /status/HnbL…     -> 200 {"is_verified":false,"message":"On chain program not verified",...,"is_closed":false}
GET /status-all/HnbL… -> 200 []
```

For comparison, `/status/verifycLy…` returns `is_verified: true` with hash `c117c361…`.

**Impact on PLAN.md (STEP 6 and STEP 10):** for devnet programs the API answers HTTP 200 with
`is_verified:false`, which looks exactly like a real "not verified". Showing it side by side would
mislead. A program id that exists on both clusters would also get the **mainnet** answer.
Proposal: on devnet show "OtterSec: mainnet only, not applicable"; if a mainnet result is shown for
the same id, label it as mainnet.

## 7. PLAN.md assumptions

| Assumption | Result |
|---|---|
| Program hash can be reproduced independently | Holds (45-byte header, trailing-zero trim, SHA-256) |
| Upgrade changes ProgramData `slot` | Holds on devnet (526876297 → 526876373) |
| otter-verify may be missing on devnet | **Wrong:** it is deployed on devnet |
| OtterSec status can be shown side by side | **Problem:** mainnet only, misleading answer for devnet |
| Linux or WSL2 | Deviation: macOS arm64; the verifiable build works under emulation |
