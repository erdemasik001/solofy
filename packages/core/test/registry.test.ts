// PDA derivation and account decoding against real devnet accounts of the deployed registry.
import { Connection, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import {
  REGISTRY_PROGRAM_ID,
  Registry,
  buildReadItYourself,
  configPda,
  idlFor,
  normalizeConfig,
  normalizeVerifier,
  programDataAddress,
  sourceHash,
  toHex,
  verifierPda,
} from "../src/index.js";
import { deployments, fixture, key, type RawAccount } from "./fixtures.js";

const accounts = fixture<{ config: RawAccount; verifiers: Record<string, RawAccount> }>(
  "registry-accounts",
);
const registry = new Registry(new Connection("http://127.0.0.1:1"));
const decode = (name: "config" | "verifier", account: RawAccount) =>
  registry.program.coder.accounts.decode(name, Buffer.from(account.data, "base64"));

describe("PDAs match the addresses created on devnet", () => {
  it("uses the deployed program id", () => {
    expect(REGISTRY_PROGRAM_ID.toBase58()).toBe(deployments.registry.programId);
  });

  it("config, verifiers and ProgramData", () => {
    expect(configPda(REGISTRY_PROGRAM_ID).toBase58()).toBe(deployments.config.address);
    for (const verifier of Object.values<{ authority: string; pda: string }>(deployments.verifiers)) {
      expect(verifierPda(REGISTRY_PROGRAM_ID, new PublicKey(verifier.authority)).toBase58()).toBe(
        verifier.pda,
      );
    }
    expect(programDataAddress(REGISTRY_PROGRAM_ID).toBase58()).toBe(
      deployments.registry.programData,
    );
  });

  it("source hash equals the value the Rust test pins (computed with Python hashlib)", async () => {
    const hash = await sourceHash({
      repoUrl: "https://github.com/erdemasik001/solofy",
      commit: "0123456789abcdef0123456789abcdef01234567",
      libraryName: "target_hello",
      mountPath: "examples/target-hello",
      baseImage: null,
    });
    expect(toHex(hash)).toBe("be164ec68338a6f3bdb9098fac819b8e81032691746127c0af0061ece4f54124");
  });
});

describe("decoding real devnet accounts through the IDL", () => {
  it("config", () => {
    const config = normalizeConfig(key(accounts.config), decode("config", accounts.config));
    expect(config).toEqual({
      address: deployments.config.address,
      admin: deployments.registry.upgradeAuthority,
      minStake: deployments.config.params.minStakeLamports,
      quorum: 2,
      attestWindowSlots: 1500,
      unbondingSlots: 3000,
      slashBps: 5000,
      heartbeatTtlSlots: 750,
    });
  });

  it("the four verifiers", () => {
    for (const [name, account] of Object.entries(accounts.verifiers)) {
      const verifier = normalizeVerifier(key(account), decode("verifier", account));
      expect(verifier).toMatchObject({
        name,
        authority: deployments.verifiers[name].authority,
        stake: 500_000_000,
        status: "active",
        slashedTotal: 0,
      });
    }
  });
});

describe("idlFor", () => {
  it("replaces the program id everywhere, including fixed account addresses", () => {
    const other = new PublicKey(deployments.targets.honest.programId);
    const idl = idlFor(other);
    const text = JSON.stringify(idl);
    expect(idl.address).toBe(other.toBase58());
    expect(text).not.toContain(REGISTRY_PROGRAM_ID.toBase58());
    expect(text.split(other.toBase58()).length - 1).toBe(2);
  });
});

describe("read it yourself", () => {
  const claim = {
    address: deployments.config.address,
    targetProgram: deployments.targets.honest.programId,
    programData: deployments.targets.honest.programData,
  };

  it("builds four calls whose curl body is the JSON-RPC body", () => {
    const calls = buildReadItYourself(registry, claim, "https://api.devnet.solana.com");
    expect(calls.map((c) => c.body.method)).toEqual([
      "getAccountInfo",
      "getProgramAccounts",
      "getAccountInfo",
      "getAccountInfo",
    ]);
    for (const call of calls) {
      expect(call.curl.endsWith(`-d '${JSON.stringify(call.body)}'`)).toBe(true);
    }
  });

  it("quotes a URL so it cannot break out of the shell argument", () => {
    const [call] = buildReadItYourself(registry, claim, "http://x/'; echo pwned; '");
    expect(call!.curl.startsWith(`curl -s 'http://x/'\\''; echo pwned; '\\''' -H`)).toBe(true);
  });
});
