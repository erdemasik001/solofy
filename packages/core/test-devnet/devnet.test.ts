// Live checks against devnet. Not part of CI: needs the network, curl and `solana-verify` on PATH.
import { execFileSync } from "node:child_process";
import { Connection, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import {
  DEVNET_GENESIS_HASH,
  OTTER_VERIFY_PROGRAM_ID,
  Registry,
  buildReadItYourself,
  computeProgramHash,
  defaultTrustedVerifiers,
  getOtterSecStatus,
  readOtterBuildParams,
} from "../src/index.js";
import { deployments, fixture, type RawAccount } from "../test/fixtures.js";

const RPC = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const connection = new Connection(RPC, "confirmed");
const registry = new Registry(connection);

const cliHash = (programId: string) =>
  execFileSync("solana-verify", ["-u", RPC, "get-program-hash", programId], { encoding: "utf8" })
    .trim()
    .split("\n")
    .at(-1)!;

describe("devnet", () => {
  it("is really devnet", async () => {
    expect(await connection.getGenesisHash()).toBe(DEVNET_GENESIS_HASH);
  });

  const programs: [string, string][] = [
    ["honest", deployments.targets.honest.programId],
    ["tampered", deployments.targets.tampered.programId],
    ["upgrade", deployments.targets.upgrade.programId],
    ["registry", deployments.registry.programId],
  ];
  for (const [name, id] of programs) {
    it(`computeProgramHash equals solana-verify for the ${name} program`, async () => {
      const mine = await computeProgramHash(connection, new PublicKey(id));
      const cli = cliHash(id);
      console.log(`${name}: core=${mine.hash} cli=${cli} slot=${mine.deploySlot}`);
      expect(mine.hash).toBe(cli);
    });
  }

  it("reads the config and the registered verifiers", async () => {
    const config = await registry.fetchConfig();
    expect(config.address).toBe(deployments.config.address);
    const verifiers = await registry.fetchVerifiers();
    const trusted = defaultTrustedVerifiers(verifiers, config);
    for (const v of Object.values<{ authority: string }>(deployments.verifiers)) {
      expect(trusted.has(v.authority)).toBe(true);
    }
  });

  it("'read it yourself' commands run against devnet", async () => {
    const honest = deployments.targets.honest;
    const calls = buildReadItYourself(
      registry,
      // No claim exists on devnet yet; the config account stands in for the claim address.
      { address: deployments.config.address, targetProgram: honest.programId, programData: honest.programData },
      RPC,
    );
    const results = calls.map((call) => {
      const out = JSON.parse(execFileSync("sh", ["-c", call.curl], { encoding: "utf8" }));
      expect(out.error, call.title).toBeUndefined();
      return out.result;
    });
    expect(results[0].value.owner).toBe(deployments.registry.programId);
    expect(results[2].value.executable).toBe(true);
    const header = Buffer.from(results[3].value.data[0], "base64");
    expect(Number(header.readBigUInt64LE(4))).toBe(honest.deploySlot);
  });

  it("reads otter-verify PDAs", async () => {
    const sample = fixture<{ account: RawAccount }>("otter-build-params").account;
    const described = new PublicKey(Buffer.from(sample.data, "base64").subarray(8, 40));
    const found = await readOtterBuildParams(connection, described);
    expect(found.status).toBe("ok");
    expect(found.status === "ok" && found.entries.map((e) => e.pda)).toContain(sample.address);

    const none = await readOtterBuildParams(connection, new PublicKey(deployments.targets.honest.programId));
    expect(none).toEqual({ status: "ok", entries: [] });
  });

  it("does not query OtterSec for devnet, and parses a real mainnet answer", async () => {
    const devnet = await getOtterSecStatus(deployments.targets.honest.programId, { cluster: "devnet" });
    expect(devnet).toMatchObject({ status: "unknown", reason: "mainnet_only" });

    const mainnet = await getOtterSecStatus(OTTER_VERIFY_PROGRAM_ID.toBase58(), { cluster: "mainnet-beta", timeoutMs: 20_000 });
    console.log(`OtterSec mainnet answer for otter-verify: ${mainnet.status}`);
    expect(["verified", "not_verified"]).toContain(mainnet.status);
  });
});
