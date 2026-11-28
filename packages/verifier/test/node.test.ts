import type { Claim, ProgramHash, Verifier } from "@solofy/core";
import { describe, expect, it, vi } from "vitest";
import {
  VerifierNode, isOpen, type BuildOutcome, type ChainClient, type NodeOptions,
} from "../src/index.js";

const REPO = "https://github.com/erdemasik001/solofy";
const ONCHAIN = "aa".repeat(32);

const claim = (over: Partial<Claim> = {}): Claim => ({
  address: "claim1", targetProgram: "target", programData: "pd", deploySlot: 10, sourceHash: "",
  requester: "r", createdSlot: 11, quorum: 2, attestWindowSlots: 100, slashBps: 5000,
  matchCount: 0, mismatchCount: 0, buildFailedCount: 0, status: "pending", finalized: false,
  finalStatus: null, firstAttestSlot: null, repoUrl: REPO, commit: "c".repeat(40),
  libraryName: "target_hello", mountPath: "examples/target-hello", baseImage: null, otterPda: null,
  ...over,
});

function setup(options: {
  claims?: Claim[];
  outcome?: BuildOutcome;
  deploySlots?: number[];
  attested?: boolean;
  slot?: number;
  self?: Partial<Verifier> | null;
  node?: Partial<NodeOptions>;
  attestError?: Error;
} = {}) {
  const claims = options.claims ?? [claim()];
  const slots = [...(options.deploySlots ?? [10])];
  const sent: [string, string, string, string][] = [];
  const events: Record<string, unknown>[] = [];
  const chain: ChainClient = {
    listClaims: async () => claims,
    fetchClaim: async (address) => claims.find((c) => c.address === address) ?? null,
    currentSlot: async () => options.slot ?? 50,
    hasAttested: async () => options.attested ?? false,
    programHash: async (): Promise<ProgramHash> => ({
      hash: ONCHAIN, programData: "pd", upgradeAuthority: null,
      deploySlot: slots.length > 1 ? slots.shift()! : slots[0]!,
    }),
    minStake: async () => 500,
    self: async () =>
      options.self === null ? null : ({ authority: "me", stake: 500, status: "active", ...options.self } as Verifier),
    attest: async (c, verdict, rebuilt, onchain) => {
      if (options.attestError) throw options.attestError;
      sent.push([c.address, verdict, rebuilt, onchain]);
      return "sig";
    },
    heartbeat: async () => "beat",
    watchClaims: () => async () => {},
  };
  const build = vi.fn(async () => options.outcome ?? { kind: "built", executableHash: ONCHAIN } as BuildOutcome);
  const node = new VerifierNode({
    chain, engine: { build }, evil: false, pollIntervalMs: 60_000, heartbeatIntervalMs: 60_000,
    policy: { repoAllowlist: [REPO], baseImageAllowlist: [] },
    log: (level, event, fields) => events.push({ level, event, ...fields }),
    retryDelayMs: 0, ...options.node,
  });
  const runOnce = async () => { await node.scan(); await node.idle(); };
  const find = (event: string) => events.filter((e) => e["event"] === event);
  return { node, build, sent, events, find, runOnce };
}

describe("verdicts", () => {
  it("attests match when the rebuild equals the chain", async () => {
    const t = setup();
    await t.runOnce();
    expect(t.sent).toEqual([["claim1", "match", ONCHAIN, ONCHAIN]]);
  });

  it("attests mismatch otherwise", async () => {
    const rebuilt = "bb".repeat(32);
    const t = setup({ outcome: { kind: "built", executableHash: rebuilt } });
    await t.runOnce();
    expect(t.sent).toEqual([["claim1", "mismatch", rebuilt, ONCHAIN]]);
  });

  it("attests buildFailed with a zero rebuilt hash for a compile error", async () => {
    const t = setup({ outcome: { kind: "compile_error", detail: "error: could not compile" } });
    await t.runOnce();
    expect(t.sent).toEqual([["claim1", "buildFailed", "0".repeat(64), ONCHAIN]]);
  });

  it("writes nothing when no verdict is possible, retries, then gives up", async () => {
    const t = setup({ outcome: { kind: "unavailable", reason: "build_unavailable", detail: "" } });
    for (let i = 0; i < 5; i++) await t.runOnce();
    expect(t.sent).toEqual([]);
    expect(t.build).toHaveBeenCalledTimes(3);
    expect(t.find("claim_skipped")[0]).toMatchObject({ reason: "gave_up" });
  });
});

describe("which claims are handled", () => {
  it("keeps voting on a claim that is already verified, while its window is open", async () => {
    const verified = claim({ status: "verified", matchCount: 2, firstAttestSlot: 20 });
    expect(isOpen(verified, 50)).toBe(true);
    const t = setup({ claims: [verified] });
    await t.runOnce();
    expect(t.sent).toHaveLength(1);
  });

  it("ignores closed windows and finalized claims", async () => {
    expect(isOpen(claim({ firstAttestSlot: 20 }), 120)).toBe(false);
    expect(isOpen(claim({ finalized: true }), 1)).toBe(false);
    const t = setup({ claims: [claim({ firstAttestSlot: 20 })], slot: 120 });
    await t.runOnce();
    expect(t.build).not.toHaveBeenCalled();
  });

  it("does not build a claim it already attested", async () => {
    const t = setup({ attested: true });
    await t.runOnce();
    expect(t.build).not.toHaveBeenCalled();
  });

  it("logs a non-allowlisted repository as skipped once, without building", async () => {
    const t = setup({ claims: [claim({ repoUrl: "https://example.com/other" })] });
    await t.runOnce();
    await t.runOnce();
    expect(t.build).not.toHaveBeenCalled();
    expect(t.sent).toEqual([]);
    expect(t.find("claim_skipped")).toEqual([
      expect.objectContaining({ reason: "repository_not_allowlisted", claim: "claim1" }),
    ]);
  });

  it("does not build a claim about a replaced deployment", async () => {
    const t = setup({ deploySlots: [11] });
    await t.runOnce();
    expect(t.build).not.toHaveBeenCalled();
    expect(t.find("claim_skipped")[0]).toMatchObject({ reason: "target_upgraded" });
  });

  it("casts no vote if the target is upgraded during the build", async () => {
    const t = setup({ deploySlots: [10, 11] });
    await t.runOnce();
    expect(t.build).toHaveBeenCalledTimes(1);
    expect(t.sent).toEqual([]);
  });

  it("waits when the RPC node lags behind the claim", async () => {
    const t = setup({ deploySlots: [9] });
    await t.runOnce();
    expect(t.sent).toEqual([]);
    expect(t.find("no_verdict_will_retry")[0]).toMatchObject({ reason: "rpc_behind" });
  });

  it("does not retry an attestation the program rejects for good", async () => {
    const t = setup({ attestError: new Error("AnchorError: TargetUpgraded") });
    await t.runOnce();
    await t.runOnce();
    expect(t.build).toHaveBeenCalledTimes(1);
    expect(t.find("claim_skipped")[0]).toMatchObject({ reason: "attest_rejected" });
  });
});

describe("evil mode", () => {
  it("attests match with a fabricated hash and never builds", async () => {
    const t = setup({
      claims: [claim({ repoUrl: "https://example.com/other" })],
      node: { evil: true },
    });
    await t.node.start();
    await t.node.idle();
    await t.node.stop();
    expect(t.build).not.toHaveBeenCalled();
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]![1]).toBe("match");
    expect(t.sent[0]![2]).not.toBe(ONCHAIN);
    expect(t.find("EVIL MODE")).toHaveLength(1);
  });
});

describe("lifecycle", () => {
  it("refuses to start unregistered, unbonding or under-staked", async () => {
    await expect(setup({ self: null }).node.start()).rejects.toThrow("not a registered verifier");
    await expect(setup({ self: { status: "unbonding" } }).node.start()).rejects.toThrow("cannot attest");
    await expect(setup({ self: { stake: 499 } }).node.start()).rejects.toThrow("cannot attest");
  });

  it("builds one claim at a time", async () => {
    let running = 0;
    let most = 0;
    const t = setup({ claims: [claim(), claim({ address: "claim2" }), claim({ address: "claim3" })] });
    t.build.mockImplementation(async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 20));
      running--;
      return { kind: "built", executableHash: ONCHAIN };
    });
    await t.runOnce();
    expect(most).toBe(1);
    expect(t.sent).toHaveLength(3);
  });

  it("interrupts the running build on stop and attests nothing", async () => {
    const t = setup();
    let aborted = false;
    t.build.mockImplementation(((_source: unknown, signal: AbortSignal) =>
      new Promise((resolve) => {
        signal.addEventListener("abort", () => {
          aborted = true;
          resolve({ kind: "unavailable", reason: "aborted", detail: "" });
        });
      })) as never);
    await t.node.start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await t.node.stop();
    expect(aborted).toBe(true);
    expect(t.sent).toEqual([]);
    expect(t.find("stopped")).toHaveLength(1);
  });
});
