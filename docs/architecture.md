# Architecture

This is the design. So far `solofy_registry` implements the config, the verifier lifecycle, claims and
attestations, finalization and slashing (the gate is not implemented);
[build-log.md](build-log.md) records what exists.

## Overview

Solana programs are upgradeable by default, and users and auditors rely on the "verified" badge in
explorers. Solofy asks **staked, independent verifiers** whether a deployment was really built from a
given source. Answers are written on-chain as attestations and combined with conservative consensus:
any disagreement makes the result `Disputed`. After the window closes, the minority side loses part of
its stake. A result is bound to one **deployment** (the ProgramData `slot`), so an upgrade makes the
old "verified" stop applying. Other programs can enforce "no funds to unverified code" on-chain with
a **gate**.

Solofy sits on top of `solana-verify` and OtterSec's service. `solana-verify` is the build engine and
build parameters can optionally come from an otter-verify PDA.

```mermaid
flowchart LR
  subgraph Chain["Solana devnet"]
    REG["solofy_registry (Anchor)<br/>Config · Verifier · Claim · Attestation"]
    TGT["Target program<br/>(BPFLoaderUpgradeable)<br/>ProgramData.slot"]
    VAULT["solofy_demo_vault<br/>uses solofy_gate"]
    OTTER["otter-verify PDA<br/>(build params, optional)"]
  end
  REQ["Requester<br/>(web app + wallet)"] -- "create_claim" --> REG
  subgraph Nodes["Verifier nodes a, b, c (+ evil, demo)"]
    W["watch Claim accounts"] --> B["git clone @commit<br/>solana-verify build (Docker)"]
    B --> H["executable hash vs<br/>on-chain program hash"]
  end
  REG -. new Claim .-> W
  OTTER -. build params .-> B
  TGT -- program data --> H
  H -- "attest (signed by node)" --> REG
  W -- heartbeat --> REG
  VAULT -- "read Claim + ProgramData.slot" --> REG
  subgraph Readers["Web app / curl"]
    R["verdict + attestations<br/>+ OtterSec status"]
  end
  REG --> R
```

## On-chain data model (`solofy_registry`)

Stake is **native SOL** (no SPL token), held as the verifier PDA's lamports above rent exemption.

### Config — seeds `["config"]`

| field | type | note |
|---|---|---|
| admin | Pubkey | may only update the config |
| min_stake | u64 | lamports; devnet default 0.5 SOL |
| quorum | u8 | default 2 |
| attest_window_slots | u64 | window starting at the first attestation; default 1500 (~10 min) |
| unbonding_slots | u64 | default 3000 |
| slash_bps | u16 | default 5000 (50%) |
| heartbeat_ttl_slots | u64 | default 750 (~5 min); older heartbeats show as offline |
| bump | u8 | |

Parameter rules, enforced on initialize and update: `min_stake > 0`, `quorum >= 1`, all slot periods
`> 0`, `slash_bps <= 10000`, and **`unbonding_slots >= 2 * attest_window_slots`**, so that time remains
to finalize and slash after a window closes.

### Verifier — seeds `["verifier", authority]`

`authority`, `name` ([u8;32]), `stake` (u64), `status` (`Active | Unbonding | Exited`),
`registered_slot`, `last_heartbeat_slot`, `unbond_requested_slot`, `attest_count` (u32),
`slashed_total` (u64), `bump`.

### Claim — seeds `["claim", target_program, deploy_slot.to_le_bytes(), source_hash]`

One claim asks: was **this deployment** of this program built from **this source**?

- `target_program`, `program_data` (Pubkey), `deploy_slot` (u64, **read on-chain** from ProgramData;
  the requester cannot choose it)
- `requester`, `created_slot`
- `quorum`, `attest_window_slots`, `slash_bps`: **copied from the config at creation**, so a later config update
  cannot change the rules of an open claim or reopen a closed window
- source: `repo_url` (String ≤ 200), `commit` (40 hex characters), `library_name` (≤ 64),
  `mount_path` (≤ 128), `base_image` (Option, ≤ 128), `otter_pda` (Option<Pubkey>)
- `source_hash` ([u8;32]) = sha256(repo_url ‖ 0x00 ‖ commit ‖ 0x00 ‖ library_name ‖ 0x00 ‖
  mount_path ‖ 0x00 ‖ base_image_or_empty). **Computed on-chain and checked against the seed.**
- `match_count`, `mismatch_count`, `build_failed_count` (u16)
- `first_attest_slot` (Option<u64>), `status` (`Pending | Verified | Disputed | Rejected`),
  `finalized`, `final_status`, `bump`

All fixed-size fields are stored first, so their offsets never move; `first_attest_slot`, the source
strings and `otter_pda` come last. `otter_pda` is not covered by `source_hash` and is whatever the
first requester wrote: it is informational, and build parameters must come from the hashed fields.

Source rules, which keep one source from having two hashes and two sources from sharing one:
`repo_url` is required, `commit` is exactly 40 lowercase hex characters, no field contains a NUL
byte, and `base_image` is omitted rather than empty.

The window is open while `now < first_attest_slot + attest_window_slots`. Before the first
attestation a claim has no deadline.

### Attestation — seeds `["attestation", claim, verifier_authority]`

`claim`, `verifier` (the authority key), `verdict` (`Match | Mismatch | BuildFailed`), `rebuilt_hash`, `onchain_hash`,
`slot`, `slashed` (bool), `bump`. **There is no update instruction**: a verifier speaks once per claim.

### Status rule (conservative consensus)

- `match >= quorum && mismatch == 0` → **Verified**
- `match > 0 && mismatch > 0` → **Disputed**
- `mismatch >= quorum && match == 0` → **Rejected**
- otherwise → **Pending**
- `BuildFailed` is counted but is not a vote for either side.

The status is recomputed on every `attest`.

### Slashing

`finalize_claim` (permissionless, once, after the window closes) writes `final_status`. A claim with no
attestation has no window and cannot be finalized; a `Pending` claim can.
`slash(attestation)` (permissionless, finalized claims only):

- If `match_count > mismatch_count`, `Mismatch` voters are slashed; in the opposite case `Match`
  voters. No slashing on a tie or for `BuildFailed`.
- The amount `stake * slash_bps / 10000` (the claim's `slash_bps`, rounded down) moves from the verifier PDA to the **incinerator**
  (`1nc1nerator11111111111111111111111111111111`), so nobody receives it.
  The runtime burns lamports sent there at the end of the block, so its balance reads 0 afterwards; the
  transaction's pre/post balances are the record of a slash.
  `attestation.slashed = true` prevents a second slash; `verifier.slashed_total` is updated.
- An unbonding verifier can still be slashed; that is the purpose of unbonding.

### Instructions

| instruction | caller | summary |
|---|---|---|
| initialize_config | program upgrade authority | create Config; the caller becomes admin |
| update_config | admin | change parameters |
| register_verifier(name, stake) | anyone | stake ≥ min_stake, moved into the PDA |
| add_stake(amount) | active verifier | amount > 0 |
| heartbeat | active verifier | last_heartbeat_slot = now |
| request_unstake | active verifier | status = Unbonding |
| withdraw_stake | unbonding verifier | after unbonding_slots, return stake; status = Exited. The account is not closed, so `slashed_total` stays and the authority cannot register again |
| create_claim(source, source_hash, deploy_slot, otter_pda) | anyone | validate target accounts; check `source_hash` and `deploy_slot` against the values computed and read on-chain |
| attest(verdict, rebuilt_hash, onchain_hash) | active verifier | window open, deploy slot unchanged, not yet attested |
| finalize_claim | anyone | write final_status after the window |
| slash | anyone | rule above |

**ProgramData validation (`create_claim`, `attest`):** the target account must be owned by
BPFLoaderUpgradeable and the address in `UpgradeableLoaderState::Program { programdata_address }`
must match the given `program_data`. `slot` and `upgrade_authority_address` are read from
ProgramData. `deploy_slot` is an instruction argument only so that it can be a PDA seed in the IDL;
the program rejects any value other than the one on-chain. Loader v4 and non-upgradeable loaders are out of scope and return a clear error.

### Gate (`solofy_gate` crate + `solofy_demo_vault` program)

`solofy_gate::require_verified(claim_ai, target_program_ai, program_data_ai) -> Result<()>` checks that
the claim account is owned by `solofy_registry`, has the right discriminator,
`claim.target_program == target`, `claim.status == Verified`, and
**`ProgramData.slot == claim.deploy_slot`** (an upgrade is rejected automatically). No CPI is needed.

`solofy_demo_vault.allocate(amount)` deposits a user's SOL into a vault PDA to allocate it to a
"strategy" program. If the gate fails, it returns `TargetNotVerified` or
`TargetUpgradedSinceVerification`.
