// The verifier node against a real registry on the local validator. Only the build is faked:
// real claims, real transactions, real account subscription.
import * as anchor from "@anchor-lang/core";
import { assert } from "chai";
import { readFileSync } from "node:fs";
import { hashProgramBytes } from "../packages/core/dist/index.js";
import {
  VerifierNode,
  rpcChainClient,
  type BuildOutcome,
  type BuildSource,
} from "../packages/verifier/dist/index.js";
import { Source, TARGET_SO, registryFixture, sourceFor } from "./fixture";

type Keypair = anchor.web3.Keypair;
type PublicKey = anchor.web3.PublicKey;

const WRONG_HASH = "cd".repeat(32);

describe("verifier node against the local registry", () => {
  const fixture = registryFixture();
  const { connection, deployTarget, newVerifier, createClaim, fetchClaim, ensureConfig, cleanup } =
    fixture;
  const programId = fixture.program.programId;

  let target: { id: PublicKey; slot: number };
  let targetHash: string;
  /** What the fake engine answers for a commit. Anything unknown gets no verdict. */
  const outcomes = new Map<string, BuildOutcome>();
  const built: string[] = [];
  const nodes: VerifierNode[] = [];

  before(async () => {
    await ensureConfig();
    target = await deployTarget();
    targetHash = await hashProgramBytes(readFileSync(TARGET_SO));
  });
  afterEach(async () => {
    for (const node of nodes.splice(0)) await node.stop();
  });
  after(cleanup);

  async function open(label: string, outcome: BuildOutcome, change: Partial<Source> = {}) {
    const source = { ...sourceFor(label), ...change };
    outcomes.set(source.commit, outcome);
    const claim = await createClaim({ target: target.id, deploySlot: target.slot, source });
    return { claim, commit: source.commit };
  }

  const rebuilt = (executableHash: string): BuildOutcome => ({ kind: "built", executableHash });

  function startNode(keypair: Keypair, evil = false, pollIntervalMs = 600_000) {
    const events: Record<string, unknown>[] = [];
    const node = new VerifierNode({
      chain: rpcChainClient(connection as never, programId as never, keypair as never),
      engine: {
        async build(source: BuildSource) {
          built.push(source.commit);
          return (
            outcomes.get(source.commit) ?? { kind: "unavailable", reason: "unknown", detail: "" }
          );
        },
      },
      log: (level, event, fields) => events.push({ level, event, ...fields }),
      policy: { repoAllowlist: [sourceFor("any").repoUrl], baseImageAllowlist: [] },
      evil,
      pollIntervalMs,
      heartbeatIntervalMs: 600_000,
    });
    nodes.push(node);
    return { node, events, started: node.start().then(() => node.idle()) };
  }

  async function eventually(check: () => boolean | Promise<boolean>, what: string) {
    for (let i = 0; i < 150; i++) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.fail(`timed out waiting for ${what}`);
  }

  const attestationOf = (claim: PublicKey, verifier: Keypair) =>
    fixture.program.account.attestation.fetchNullable(
      fixture.attestationPda(claim, verifier.publicKey),
    );
  const hex = (bytes: number[]) => Buffer.from(bytes).toString("hex");

  it("votes match, mismatch and buildFailed, and nothing without a verdict", async () => {
    const match = await open("node-match", rebuilt(targetHash));
    const mismatch = await open("node-mismatch", rebuilt(WRONG_HASH));
    const broken = await open("node-broken", { kind: "compile_error", detail: "x" });
    const unavailable = await open("node-unavailable", {
      kind: "unavailable",
      reason: "build_unavailable",
      detail: "docker is down",
    });
    const verifier = await newVerifier();
    await startNode(verifier).started;

    const expected: [PublicKey, object, string][] = [
      [match.claim, { match: {} }, targetHash],
      [mismatch.claim, { mismatch: {} }, WRONG_HASH],
      [broken.claim, { buildFailed: {} }, "0".repeat(64)],
    ];
    for (const [claim, verdict, rebuiltHash] of expected) {
      const record = await attestationOf(claim, verifier);
      assert.isNotNull(record);
      assert.deepEqual(record!.verdict as object, verdict);
      assert.equal(hex(record!.rebuiltHash), rebuiltHash);
      assert.equal(hex(record!.onchainHash), targetHash);
    }
    assert.isNull(await attestationOf(unavailable.claim, verifier));
    assert.equal((await fetchClaim(unavailable.claim)).matchCount, 0);
  });

  it("skips a repository outside the allowlist without building it", async () => {
    const { claim, commit } = await open("node-outsider", rebuilt(targetHash), {
      repoUrl: "https://example.com/not-allowlisted",
    });
    const verifier = await newVerifier();
    const { events, started } = startNode(verifier);
    await started;

    assert.notInclude(built, commit);
    assert.isNull(await attestationOf(claim, verifier));
    assert.exists(
      events.find(
        (e) =>
          e["event"] === "claim_skipped" &&
          e["claim"] === claim.toBase58() &&
          e["reason"] === "repository_not_allowlisted",
      ),
    );
  });

  it("picks up a new claim through the subscription, then votes on it only once", async () => {
    const verifier = await newVerifier();
    const first = startNode(verifier); // polls only every 10 minutes
    await first.started;
    const { claim, commit } = await open("node-subscribed", rebuilt(targetHash));
    await eventually(async () => (await attestationOf(claim, verifier)) !== null, "the vote");
    await first.node.stop();

    const buildsBefore = built.filter((c) => c === commit).length;
    await startNode(verifier).started;
    assert.equal(built.filter((c) => c === commit).length, buildsBefore, "built again");
    assert.equal((await fetchClaim(claim)).matchCount, 1);
  });

  it("keeps voting after the claim is verified, so a dishonest vote ends in disputed", async () => {
    const { claim } = await open("node-consensus", rebuilt(WRONG_HASH));
    const evil = await newVerifier();
    const honest = [await newVerifier(), await newVerifier(), await newVerifier()];

    const dishonest = startNode(evil, true);
    await dishonest.started;
    assert.equal((await fetchClaim(claim)).matchCount, 1);
    const record = await attestationOf(claim, evil);
    assert.deepEqual(record!.verdict, { match: {} });
    assert.notEqual(hex(record!.rebuiltHash), targetHash, "the evil hash is fabricated");

    for (const verifier of honest) await startNode(verifier).started;
    const state = await fetchClaim(claim);
    assert.deepEqual([state.matchCount, state.mismatchCount], [1, 3]);
    assert.deepEqual(state.status, { disputed: {} } as never);
  });

  it("sends a heartbeat when it starts", async () => {
    const verifier = await newVerifier();
    const { events, started } = startNode(verifier);
    await started;
    const account = await fixture.program.account.verifier.fetch(
      fixture.verifierPda(verifier.publicKey),
    );
    assert.isAbove(account.lastHeartbeatSlot.toNumber(), 0);
    assert.exists(events.find((e) => e["event"] === "heartbeat"));
  });
});
