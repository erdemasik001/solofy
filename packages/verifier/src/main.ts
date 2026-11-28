import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { solanaVerifyEngine } from "./build.js";
import { assertAllowedCluster, rpcChainClient } from "./chain.js";
import { loadConfig } from "./config.js";
import { run } from "./exec.js";
import { jsonLogger } from "./log.js";
import { VerifierNode } from "./node.js";

async function main(): Promise<void> {
  const config = loadConfig(process.argv.slice(2), process.env);
  const log = jsonLogger(config.name);
  if (config.evil) {
    process.stderr.write(
      "\n##########################################\n" +
        "#  EVIL MODE: attests without building.  #\n" +
        "#  For the slashing demo only.           #\n" +
        "##########################################\n\n",
    );
  }
  const keypair = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(config.keypairPath, "utf8")) as number[]),
  );
  const connection = new Connection(config.rpcUrl, {
    commitment: "confirmed",
    ...(config.wsUrl ? { wsEndpoint: config.wsUrl } : {}),
  });
  await assertAllowedCluster(connection);

  const node = new VerifierNode({
    chain: rpcChainClient(connection, new PublicKey(config.programId), keypair),
    engine: solanaVerifyEngine({ workdir: config.workdir, timeoutMs: config.buildTimeoutMs, run }),
    log,
    policy: config,
    evil: config.evil,
    pollIntervalMs: config.pollIntervalMs,
    heartbeatIntervalMs: config.heartbeatIntervalMs,
  });
  // The URL may carry an API key, so only its origin is logged.
  log("info", "config", {
    rpc: new URL(config.rpcUrl).origin,
    programId: config.programId,
    repoAllowlist: config.repoAllowlist,
    baseImageAllowlist: config.baseImageAllowlist,
    workdir: config.workdir,
  });

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) process.exit(1);
    stopping = true;
    log("info", "shutting_down", { signal });
    node.stop().then(
      () => process.exit(0),
      (error: unknown) => {
        log("error", "shutdown_failed", { error: String(error) });
        process.exit(1);
      },
    );
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  await node.start();
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
