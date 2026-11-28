import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { REGISTRY_PROGRAM_ID } from "@solofy/core";

export interface VerifierConfig {
  name: string;
  evil: boolean;
  rpcUrl: string;
  wsUrl: string | undefined;
  keypairPath: string;
  programId: string;
  repoAllowlist: string[];
  baseImageAllowlist: string[];
  workdir: string;
  buildTimeoutMs: number;
  pollIntervalMs: number;
  heartbeatIntervalMs: number;
}

const list = (value: string | undefined): string[] =>
  (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

function positiveInt(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`${name} must be a positive integer`);
  return parsed;
}

/** Command line flags win over environment variables. Paths are made absolute. */
export function loadConfig(argv: string[], env: NodeJS.ProcessEnv): VerifierConfig {
  const { values } = parseArgs({
    args: argv,
    options: {
      name: { type: "string" },
      evil: { type: "boolean", default: false },
      keypair: { type: "string" },
      rpc: { type: "string" },
      allowlist: { type: "string" },
      workdir: { type: "string" },
    },
  });
  const keypairPath = values.keypair ?? env["VERIFIER_KEYPAIR"];
  if (!keypairPath) throw new Error("Set VERIFIER_KEYPAIR or pass --keypair");
  const name =
    values.name ?? keypairPath.split("/").pop()!.replace(/\.json$/, "");
  const workdir = resolve(values.workdir ?? env["VERIFIER_WORKDIR"] ?? ".verifier-work", name);
  // `solana-verify` passes the path to `docker -v`, where ':' separates options.
  if (workdir.includes(":")) throw new Error("VERIFIER_WORKDIR must not contain ':'");

  return {
    name,
    evil: values.evil ?? false,
    rpcUrl: values.rpc ?? env["SOLANA_RPC_URL"] ?? "https://api.devnet.solana.com",
    wsUrl: env["SOLANA_WS_URL"] || undefined,
    keypairPath: resolve(keypairPath),
    programId: env["SOLOFY_PROGRAM_ID"] || REGISTRY_PROGRAM_ID.toBase58(),
    repoAllowlist: list(values.allowlist ?? env["VERIFIER_REPO_ALLOWLIST"]),
    baseImageAllowlist: list(env["VERIFIER_BASE_IMAGE_ALLOWLIST"]),
    workdir,
    buildTimeoutMs: positiveInt(env["VERIFIER_BUILD_TIMEOUT_MS"], 15 * 60_000, "VERIFIER_BUILD_TIMEOUT_MS"),
    pollIntervalMs: positiveInt(env["VERIFIER_POLL_INTERVAL_MS"], 30_000, "VERIFIER_POLL_INTERVAL_MS"),
    heartbeatIntervalMs: positiveInt(env["VERIFIER_HEARTBEAT_INTERVAL_MS"], 120_000, "VERIFIER_HEARTBEAT_INTERVAL_MS"),
  };
}
