// Initializes the registry config and registers the demo verifiers on devnet.
// Safe to re-run: existing accounts are left alone. Writes public data to deployments/devnet.json.
//
//   anchor build && pnpm exec ts-node -P tsconfig.json scripts/devnet-setup.ts
import * as anchor from "@anchor-lang/core";
import { Program } from "@anchor-lang/core";
import { readFileSync, writeFileSync } from "node:fs";
import idl from "../target/idl/solofy_registry.json";
import type { SolofyRegistry } from "../target/types/solofy_registry";

const { Connection, Keypair, PublicKey, SystemProgram, Transaction, LAMPORTS_PER_SOL } =
  anchor.web3;
const { BN } = anchor;

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const BPF_LOADER_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const DEPLOYMENTS = "deployments/devnet.json";
const VERIFIERS = ["verifier-a", "verifier-b", "verifier-c", "verifier-evil"];

// PLAN.md devnet defaults.
const PARAMS = {
  minStake: new BN(LAMPORTS_PER_SOL / 2),
  quorum: 2,
  attestWindowSlots: new BN(1_500),
  unbondingSlots: new BN(3_000),
  slashBps: 5_000,
  heartbeatTtlSlots: new BN(750),
};
const STAKE = PARAMS.minStake;
// Stake plus room for account rent and transaction fees while attesting.
const VERIFIER_BALANCE = 0.7 * LAMPORTS_PER_SOL;

const keypair = (name: string) =>
  Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(`keys/${name}.json`, "utf8")) as number[]),
  );

async function main() {
  const connection = new Connection(
    process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
    "confirmed",
  );
  const genesis = await connection.getGenesisHash();
  if (genesis !== DEVNET_GENESIS) {
    throw new Error(`Refusing to run: ${connection.rpcEndpoint} is not devnet (${genesis})`);
  }

  const deployer = keypair("deployer");
  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(deployer), {
    commitment: "confirmed",
  });
  const program = new Program<SolofyRegistry>(idl as SolofyRegistry, provider);
  const pda = (seeds: Buffer[], programId = program.programId) =>
    PublicKey.findProgramAddressSync(seeds, programId)[0];

  const record = JSON.parse(readFileSync(DEPLOYMENTS, "utf8"));
  const save = () => writeFileSync(DEPLOYMENTS, JSON.stringify(record, null, 2) + "\n");

  const config = pda([Buffer.from("config")]);
  if ((await connection.getAccountInfo(config)) === null) {
    const tx = await program.methods
      .initializeConfig(PARAMS)
      .accountsPartial({
        admin: deployer.publicKey,
        config,
        program: program.programId,
        programData: pda([program.programId.toBuffer()], BPF_LOADER_UPGRADEABLE),
      })
      .rpc();
    record.config = { address: config.toBase58(), initializeTx: tx };
    save();
    console.log(`config ${config.toBase58()} initialized: ${tx}`);
  } else {
    console.log(`config ${config.toBase58()} already exists`);
  }

  record.verifiers ??= {};
  for (const name of VERIFIERS) {
    const authority = keypair(name);
    const verifier = pda([Buffer.from("verifier"), authority.publicKey.toBuffer()]);
    if ((await connection.getAccountInfo(verifier)) !== null) {
      console.log(`${name} already registered`);
      continue;
    }
    const entry: Record<string, string> = {
      authority: authority.publicKey.toBase58(),
      pda: verifier.toBase58(),
    };

    const missing = VERIFIER_BALANCE - (await connection.getBalance(authority.publicKey));
    if (missing > 0) {
      entry.fundTx = await provider.sendAndConfirm(
        new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: deployer.publicKey,
            toPubkey: authority.publicKey,
            lamports: missing,
          }),
        ),
      );
    }

    const label = Buffer.alloc(32);
    label.write(name);
    entry.registerTx = await program.methods
      .registerVerifier([...label], STAKE)
      .accountsPartial({ authority: authority.publicKey, config, verifier })
      .signers([authority])
      .rpc();
    record.verifiers[name] = entry;
    save();
    console.log(`${name} registered: ${entry.registerTx}`);
  }

  console.log("\n--- on-chain state");
  const c = await program.account.config.fetch(config);
  console.log(
    `config admin=${c.admin.toBase58()} minStake=${c.minStake} quorum=${c.quorum} window=${c.attestWindowSlots} unbonding=${c.unbondingSlots} slashBps=${c.slashBps} heartbeatTtl=${c.heartbeatTtlSlots}`,
  );
  for (const v of await program.account.verifier.all()) {
    const label = Buffer.from(v.account.name).toString("utf8").replace(/\0+$/, "");
    console.log(
      `${label.padEnd(14)} ${v.publicKey.toBase58()} stake=${v.account.stake} status=${Object.keys(v.account.status)[0]}`,
    );
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
