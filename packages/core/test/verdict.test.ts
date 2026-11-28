import { describe, expect, it } from "vitest";
import {
  computeStatus,
  computeVerdict,
  defaultTrustedVerifiers,
  isStale,
  type Attestation,
  type Verdict,
  type Verifier,
} from "../src/index.js";

describe("computeStatus mirrors the on-chain rule", () => {
  it("covers the same combinations as the Rust test", () => {
    const table: [number, number, string][] = [
      [0, 0, "pending"],
      [2, 0, "verified"],
      [1, 0, "pending"],
      [1, 1, "disputed"],
      [0, 2, "rejected"],
      [0, 1, "pending"],
      [2, 1, "disputed"],
      [1, 5, "disputed"],
    ];
    for (const [m, n, expected] of table) expect(computeStatus(m, n, 2)).toBe(expected);
  });

  it("matches for every tally 0..=8 and quorum 1..=5", () => {
    for (let quorum = 1; quorum <= 5; quorum++) {
      for (let m = 0; m <= 8; m++) {
        for (let n = 0; n <= 8; n++) {
          const expected =
            m > 0 && n > 0
              ? "disputed"
              : n === 0 && m >= quorum
                ? "verified"
                : m === 0 && n >= quorum
                  ? "rejected"
                  : "pending";
          expect(computeStatus(m, n, quorum), `${m}/${n} q${quorum}`).toBe(expected);
        }
      }
    }
  });
});

const attestation = (verifier: string, verdict: Verdict, claim = "claim"): Attestation => ({
  address: `${claim}-${verifier}`,
  claim,
  verifier,
  verdict,
  rebuiltHash: "",
  onchainHash: "",
  slot: 1,
  slashed: false,
});

describe("computeVerdict counts only trusted verifiers", () => {
  const votes = [
    attestation("a", "mismatch"),
    attestation("b", "mismatch"),
    attestation("c", "mismatch"),
    attestation("evil", "match"),
  ];
  const claim = { address: "claim", quorum: 2, status: "disputed" as const };

  it("removing the dishonest verifier turns disputed into rejected", () => {
    const verdict = computeVerdict(claim, votes, new Set(["a", "b", "c"]));
    expect(verdict.status).toBe("rejected");
    expect(verdict.onChainStatus).toBe("disputed");
    expect(verdict.differsFromOnChain).toBe(true);
    expect(verdict.untrusted.map((a) => a.verifier)).toEqual(["evil"]);
    expect([verdict.matchCount, verdict.mismatchCount]).toEqual([0, 3]);
  });

  it("agrees with the chain when everyone is trusted", () => {
    const verdict = computeVerdict(claim, votes, new Set(["a", "b", "c", "evil"]));
    expect(verdict.status).toBe("disputed");
    expect(verdict.differsFromOnChain).toBe(false);
  });

  it("is pending when nobody is trusted, whatever the chain says", () => {
    expect(computeVerdict(claim, votes, new Set()).status).toBe("pending");
  });

  it("uses the claim's quorum", () => {
    const one = [attestation("a", "match")];
    const trusted = new Set(["a"]);
    expect(computeVerdict({ ...claim, quorum: 1 }, one, trusted).status).toBe("verified");
    expect(computeVerdict({ ...claim, quorum: 2 }, one, trusted).status).toBe("pending");
  });

  it("ignores attestations about other claims", () => {
    const mixed = [attestation("a", "match"), attestation("b", "mismatch", "other")];
    const verdict = computeVerdict(claim, mixed, new Set(["a", "b"]));
    expect([verdict.matchCount, verdict.mismatchCount]).toEqual([1, 0]);
    expect(verdict.untrusted).toEqual([]);
  });

  it("counts BuildFailed for neither side", () => {
    const verdict = computeVerdict(
      claim,
      [attestation("a", "buildFailed"), attestation("b", "match")],
      new Set(["a", "b"]),
    );
    expect(verdict).toMatchObject({ status: "pending", buildFailedCount: 1, matchCount: 1 });
  });
});

describe("default trusted list", () => {
  const verifier = (authority: string, over: Partial<Verifier>): Verifier => ({
    address: authority,
    authority,
    name: authority,
    stake: 500,
    status: "active",
    registeredSlot: 0,
    lastHeartbeatSlot: 0,
    unbondRequestedSlot: 0,
    attestCount: 0,
    slashedTotal: 0,
    ...over,
  });

  it("is active verifiers with at least the minimum stake", () => {
    const set = defaultTrustedVerifiers(
      [
        verifier("ok", {}),
        verifier("slashed-below-min", { stake: 499 }),
        verifier("unbonding", { status: "unbonding" }),
        verifier("exited", { status: "exited", stake: 0 }),
      ],
      { minStake: 500 },
    );
    expect([...set]).toEqual(["ok"]);
  });

  it("marks a claim stale once the deploy slot changes", () => {
    expect(isStale({ deploySlot: 10 }, 10)).toBe(false);
    expect(isStale({ deploySlot: 10 }, 11)).toBe(true);
  });
});
