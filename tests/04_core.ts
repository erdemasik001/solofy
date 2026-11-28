// packages/core against a real registry on the local validator, including real claims.
import * as anchor from "@anchor-lang/core";
import { assert } from "chai";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  Registry,
  attestationPda,
  buildReadItYourself,
  claimPda,
  computeProgramHash,
  computeVerdict,
  configPda,
  defaultTrustedVerifiers,
  hashProgramBytes,
  sourceHash,
  toHex,
  verifierPda,
} from "../packages/core/dist/index.js";
import { MIN_STAKE, TARGET_SO, registryFixture, sourceFor } from "./fixture";

type Keypair = anchor.web3.Keypair;
type PublicKey = anchor.web3.PublicKey;

describe("packages/core against the local registry", () => {
  const fixture = registryFixture();
  const { connection, deployTarget, newVerifier, createClaim, attest, ensureConfig, cleanup } =
    fixture;
  const programId = fixture.program.programId;
  const registry = new Registry(connection, programId);
  const source = sourceFor("core");

  let target: { id: PublicKey; slot: number };
  let claim: PublicKey;
  let voters: Keypair[];

  before(async () => {
    await ensureConfig();
    target = await deployTarget();
    claim = await createClaim({ target: target.id, deploySlot: target.slot, source });
    voters = [];
    for (let i = 0; i < 4; i++) voters.push(await newVerifier());
    for (const [i, verdict] of (["mismatch", "mismatch", "mismatch", "match"] as const).entries()) {
      await attest(claim, target.id, voters[i]!, verdict);
    }
  });
  after(cleanup);

  it("derives the same PDAs the program uses", async () => {
    assert.equal(configPda(programId).toBase58(), fixture.config.toBase58());
    const hash = await sourceHash(source);
    assert.equal(claimPda(programId, target.id, target.slot, hash).toBase58(), claim.toBase58());
    const voter = voters[0]!.publicKey;
    assert.equal(
      verifierPda(programId, voter).toBase58(),
      fixture.verifierPda(voter).toBase58(),
    );
    assert.equal(
      attestationPda(programId, claim, voter).toBase58(),
      fixture.attestationPda(claim, voter).toBase58(),
    );
  });

  it("fetches and decodes config, verifiers, claims and attestations", async () => {
    assert.equal((await registry.fetchConfig()).minStake, MIN_STAKE);

    const fetched = await registry.fetchClaim(claim);
    assert.equal(fetched.targetProgram, target.id.toBase58());
    assert.equal(fetched.deploySlot, target.slot);
    assert.equal(fetched.sourceHash, toHex(await sourceHash(source)));
    assert.equal(fetched.commit, source.commit);
    assert.equal(fetched.status, "disputed");
    assert.isNull(fetched.finalStatus);
    assert.isNumber(fetched.firstAttestSlot);

    assert.deepEqual(
      (await registry.fetchClaims(target.id)).map((c) => c.address),
      [claim.toBase58()],
    );

    const attestations = await registry.fetchAttestations(claim);
    assert.sameMembers(
      attestations.map((a) => a.verifier),
      voters.map((v) => v.publicKey.toBase58()),
    );
    const known = new Set((await registry.fetchVerifiers()).map((v) => v.authority));
    for (const voter of voters) assert.isTrue(known.has(voter.publicKey.toBase58()));
  });

  it("gives a different client verdict once the dishonest verifier is untrusted", async () => {
    const trusted = defaultTrustedVerifiers(
      await registry.fetchVerifiers(),
      await registry.fetchConfig(),
    );
    const fetched = await registry.fetchClaim(claim);
    const attestations = await registry.fetchAttestations(claim);

    assert.equal(computeVerdict(fetched, attestations, trusted).status, "disputed");
    trusted.delete(voters[3]!.publicKey.toBase58());
    const verdict = computeVerdict(fetched, attestations, trusted);
    assert.equal(verdict.status, "rejected");
    assert.equal(verdict.onChainStatus, "disputed");
  });

  it("hashes the deployed target like the rule applied to its .so file", async () => {
    const result = await computeProgramHash(connection, target.id, "confirmed");
    assert.equal(result.deploySlot, target.slot);
    assert.equal(result.hash, await hashProgramBytes(readFileSync(TARGET_SO)));
  });

  it("'read it yourself' curl commands return the same accounts", async () => {
    // The commands read at the RPC's default commitment (finalized), so wait for it to catch up.
    const slot = await connection.getSlot("confirmed");
    while ((await connection.getSlot("finalized")) <= slot) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    const calls = buildReadItYourself(
      registry,
      await registry.fetchClaim(claim),
      connection.rpcEndpoint,
    );
    const [claimCall, attestationsCall, programCall, headerCall] = calls.map(
      (call) => JSON.parse(execFileSync("sh", ["-c", call.curl], { encoding: "utf8" })).result,
    );
    const raw = await connection.getAccountInfo(claim, "finalized");
    assert.equal(claimCall.value.data[0], raw!.data.toString("base64"));
    assert.sameMembers(
      attestationsCall.map((a: { pubkey: string }) => a.pubkey),
      voters.map((v) => attestationPda(programId, claim, v.publicKey).toBase58()),
    );
    assert.isTrue(programCall.value.executable);
    assert.equal(
      Number(Buffer.from(headerCall.value.data[0], "base64").readBigUInt64LE(4)),
      target.slot,
    );
  });
});
