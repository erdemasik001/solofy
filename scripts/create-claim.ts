// Opens a claim on devnet about a program's current deployment.
//
//   pnpm exec ts-node -P tsconfig.json scripts/create-claim.ts --target honest --commit <sha>
//
// --target is a name from deployments/devnet.json or a program id. --repo, --mount and --library
// default to the demo target source.
import * as anchor from "@anchor-lang/core";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  DEVNET_GENESIS_HASH,
  claimPda,
  computeProgramHash,
  configPda,
  idlFor,
  programDataAddress,
  sourceHash,
} from "../packages/core/dist/index.js";
import type { SolofyRegistry } from "../target/types/solofy_registry";

const { values } = parseArgs({
  options: {
    target: { type: "string" },
    commit: { type: "string" },
    repo: { type: "string" },
    mount: { type: "string" },
    library: { type: "string" },
    "base-image": { type: "string" },
  },
});

async function main() {
  if (!values.target || !values.commit) throw new Error("--target and --commit are required");
  const deployments = JSON.parse(readFileSync("deployments/devnet.json", "utf8"));
  const connection = new anchor.web3.Connection(
    process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
    "confirmed",
  );
  const genesis = await connection.getGenesisHash();
  if (genesis !== DEVNET_GENESIS_HASH) {
    throw new Error(`Refusing to run: ${connection.rpcEndpoint} is not devnet (${genesis})`);
  }
  const requester = anchor.web3.Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync("keys/deployer.json", "utf8")) as number[]),
  );
  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(requester), {
    commitment: "confirmed",
  });
  const programId = new anchor.web3.PublicKey(deployments.registry.programId);
  const program = new anchor.Program<SolofyRegistry>(idlFor(programId as never) as never, provider);

  const target = new anchor.web3.PublicKey(
    deployments.targets[values.target]?.programId ?? values.target,
  );
  const demo = deployments.targets.source;
  const source = {
    repoUrl: values.repo ?? demo.repository,
    commit: values.commit,
    libraryName: values.library ?? demo.libraryName,
    mountPath: values.mount ?? demo.mountPath,
    baseImage: values["base-image"] ?? null,
  };
  const { deploySlot } = await computeProgramHash(connection as never, target as never, "confirmed");
  if (deploySlot === null) throw new Error("Only upgradeable programs can have claims");
  const hash = await sourceHash(source);
  const claim = claimPda(programId as never, target as never, deploySlot, hash);

  if (await connection.getAccountInfo(claim as never)) {
    console.log(JSON.stringify({ claim: claim.toBase58(), created: false }));
    return;
  }
  const signature = await program.methods
    .createClaim(source, [...hash], new anchor.BN(deploySlot), null)
    .accountsPartial({
      requester: requester.publicKey,
      config: configPda(programId as never) as never,
      claim: claim as never,
      targetProgram: target,
      programData: programDataAddress(target as never) as never,
    })
    .rpc();
  console.log(
    JSON.stringify({ claim: claim.toBase58(), created: true, target: target.toBase58(), deploySlot, ...source, signature }),
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
