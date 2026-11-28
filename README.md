# Solofy

Source-to-bytecode verification for Solana programs by multiple, staked, independent verifiers.

**Status: work in progress.** Devnet only. `solofy_registry` has its config, verifier lifecycle,
claims, attestations, finalization and slashing. It is tested locally and deployed to devnet with four
registered demo verifiers. `packages/core` is the TypeScript library over it and
[`packages/verifier`](packages/verifier/README.md) is the verifier node, which has attested on devnet.
The gate and the web app are not implemented yet.

## Devnet contracts

| Program | Address |
|---|---|
| `solofy_registry` | [`7PtiwEYkhaVaXqCX2aGtoeP2Edi9QyL19BCkrE85eNmP`](https://explorer.solana.com/address/7PtiwEYkhaVaXqCX2aGtoeP2Edi9QyL19BCkrE85eNmP?cluster=devnet) |

The deployed registry is a verifiable build: `solana-verify build --library-name solofy_registry` on a
fresh clone at commit `9dd7d3b` gives the same hash as `solana-verify get-program-hash` for the program
on devnet (`e05efdb52cccd43152bb47a1d37bfbf0ef475e7d16e08344e8f34a5da48e8337`). All devnet addresses and
transactions are in [deployments/devnet.json](deployments/devnet.json).

### Demo targets

Three deployments of [`examples/target-hello`](examples/target-hello), a program that moves no funds and
only logs its constants. A claim for each one points at the same clean source, commit
[`ff705f0`](https://github.com/erdemasik001/solofy/tree/ff705f0d554663cc180a7dee3e77265e50fb09b7/examples/target-hello).

| Target | Address | Built from | Program hash | Expected verdict |
|---|---|---|---|---|
| honest | [`7muHszZd…`](https://explorer.solana.com/address/7muHszZdG7ALftGkfVckTa9FXCLS1og1noRGfk2xTQca?cluster=devnet) | `ff705f0` | `3031887b…` | Match |
| tampered | [`Bfvfhvye…`](https://explorer.solana.com/address/BfvfhvyeMZ3RnAn8VXgW5gxE1b2UmQDdnXSa7TrU9TsA?cluster=devnet) | `1918a3c` (`demo/tampered`) | `fd518b00…` | Mismatch |
| upgrade | [`2FxGarvX…`](https://explorer.solana.com/address/2FxGarvX1NKA9qbyRzsT2Cu2BPg9jzPgaFGqjkS8AQ9K?cluster=devnet) | `ff705f0`, to be upgraded to `ee95c95` | `3031887b…` | Match until upgraded |

The tampered binary differs from the source it claims by **one line**
([compare](https://github.com/erdemasik001/solofy/compare/ff705f0...1918a3c)):

```diff
-pub const FEE_BPS: u64 = 30;
+pub const FEE_BPS: u64 = 3000;
```

The source says the fee is 0.3%; the deployed binary was built with 30%. The fee is a demo value that is
only logged. The `demo/*` branches exist for this demo and are not meant to be merged.

## Idea

`solana-verify` shows that a build can be reproduced. Solofy is designed to answer the next question,
whom to trust about it: independent verifiers stake SOL and record on-chain whether a specific
deployment was built from a specific source. A verifier on the losing side of a dispute is slashed, a
result stops applying when the program is upgraded, and other programs can refuse to interact with
unverified code.

Solofy is a layer on top of `solana-verify`, not a replacement for it. These are design goals; see
[docs/architecture.md](docs/architecture.md) for the design and the build log for what exists.

## Repository layout

| Path | Content |
|---|---|
| `programs/solofy_registry` | Anchor program: verifiers, claims, attestations |
| `programs/solofy_demo_vault` | Anchor program that will use the gate |
| `crates/solofy_gate` | On-chain gate crate |
| `examples/target-hello` | Demo target built with `solana-verify` (separate Cargo workspace) |
| `packages/core`, `packages/verifier` | TypeScript library and verifier node |
| `apps/web` | Web app (Vite + React) |

## Development

Requires Anchor 1.2.2, Solana CLI 4.1.2, `solana-verify` 0.5.2, Docker, Node >= 22.12 and pnpm 12.

Program keypairs are not committed. On a fresh clone, create your own and sync the program ids
(this rewrites `declare_id!` and `Anchor.toml` locally):

```bash
mkdir -p keys && solana-keygen new --no-bip39-passphrase -o keys/deployer.json
anchor keys sync
```

```bash
pnpm install
anchor build
anchor test --validator legacy
pnpm --filter @solofy/core build   # the other packages depend on its output
pnpm -r typecheck
pnpm typecheck:anchor
pnpm -r test
```

`pnpm --filter @solofy/core test:devnet` runs live checks against devnet, including that the library's
program hash equals `solana-verify get-program-hash`. After changing the program, run
`scripts/sync-idl.sh` to update the IDL committed in `packages/core`.

`--validator legacy` selects `solana-test-validator` instead of Anchor's default, Surfpool.

## Prior work & what was built when

The idea behind Solofy comes from two earlier projects by the same author:

- **Sorofy** (Stellar): link to be added.
- **Arkify** (Arkiv): link to be added.

Only the idea and concepts are carried over. **No code or files were copied from either project**;
everything in this repository is written here.

Hackathon: Dev3pack Global Hackathon, 27–29 November 2026. Work before 27 November 00:00 (UTC+3) is
labelled `pre-hackathon`. So far that covers toolchain setup, a local build and a localnet rehearsal,
and research (part of STEP 0). The [build log](docs/build-log.md) records the phase of every step.

## License

[MIT](LICENSE)
