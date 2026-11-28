import * as anchor from "@anchor-lang/core";
import { assert } from "chai";
import { expectFailure, waitForSlot } from "./helpers";
import { MIN_STAKE, PARAMS, VerdictName, registryFixture, sourceFor } from "./fixture";

const { PublicKey, Keypair } = anchor.web3;
const { BN } = anchor;
type Keypair = anchor.web3.Keypair;
type PublicKey = anchor.web3.PublicKey;

const INCINERATOR = new PublicKey("1nc1nerator11111111111111111111111111111111");
const WINDOW = 30;
const UNBONDING = WINDOW * 2;
const SUITE_PARAMS = {
  ...PARAMS,
  attestWindowSlots: new BN(WINDOW),
  unbondingSlots: new BN(UNBONDING),
};
const HALF = MIN_STAKE / 2;

describe("solofy_registry: finalization and slashing", () => {
  const fixture = registryFixture(SUITE_PARAMS);
  const {
    program, connection, config, verifierPda, attestationPda, deployTarget, updateConfig,
    newVerifier, createClaim, attest, fetchClaim, ensureConfig, cleanup,
  } = fixture;

  let target: { id: PublicKey; slot: number };
  before(async () => {
    await ensureConfig();
    target = await deployTarget();
  });
  after(cleanup);

  /** A claim with one fresh verifier per vote, so every test starts from untouched stakes. */
  async function votedClaim(label: string, votes: VerdictName[]) {
    const claim = await createClaim({
      target: target.id,
      deploySlot: target.slot,
      source: sourceFor(label),
    });
    const voters: Keypair[] = [];
    for (const _ of votes) voters.push(await newVerifier());
    for (const [i, verdict] of votes.entries()) {
      await attest(claim, target.id, voters[i]!, verdict);
    }
    return { claim, voters };
  }

  const finalize = (claim: PublicKey) =>
    program.methods.finalizeClaim().accountsPartial({ claim }).rpc();

  async function waitForWindow(claim: PublicKey) {
    const first = (await fetchClaim(claim)).firstAttestSlot!.toNumber();
    await waitForSlot(connection, first + WINDOW);
  }

  async function finalized(label: string, votes: VerdictName[]) {
    const result = await votedClaim(label, votes);
    await waitForWindow(result.claim);
    await finalize(result.claim);
    return result;
  }

  const slash = (
    claim: PublicKey,
    voter: PublicKey,
    overrides: { attestation?: PublicKey; verifier?: PublicKey; incinerator?: PublicKey } = {},
  ) =>
    program.methods
      .slash()
      .accountsPartial({
        claim,
        attestation: overrides.attestation ?? attestationPda(claim, voter),
        verifier: overrides.verifier ?? verifierPda(voter),
        incinerator: overrides.incinerator ?? INCINERATOR,
      })
      .rpc();

  const fetchVerifier = (authority: PublicKey) =>
    program.account.verifier.fetch(verifierPda(authority));
  const lamports = (key: PublicKey) => connection.getBalance(key, "confirmed");

  /** How much a transaction itself added to an account, from the transaction's balance records. */
  async function creditInTransaction(signature: string, key: PublicKey): Promise<number> {
    const tx = await connection.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    assert.isNotNull(tx?.meta, "transaction not found");
    const index = tx!.transaction.message.staticAccountKeys.findIndex((k) => k.equals(key));
    assert.isAtLeast(index, 0, "account not in transaction");
    return tx!.meta!.postBalances[index]! - tx!.meta!.preBalances[index]!;
  }

  describe("finalize_claim", () => {
    it("rejects a claim nobody has attested to", async () => {
      const { claim } = await votedClaim("never-attested", []);
      await expectFailure(finalize(claim), "WindowStillOpen");
    });

    it("rejects while the window is open, then fixes the final status exactly once", async () => {
      const { claim } = await votedClaim("finalize", ["match", "match"]);
      await expectFailure(finalize(claim), "WindowStillOpen");
      assert.isFalse((await fetchClaim(claim)).finalized);

      await waitForWindow(claim);
      await finalize(claim);
      const account = await fetchClaim(claim);
      assert.isTrue(account.finalized);
      assert.deepEqual(account.finalStatus, { verified: {} });
      assert.equal(account.slashBps, PARAMS.slashBps);

      await expectFailure(finalize(claim), "AlreadyFinalized");
      const late = await newVerifier();
      await expectFailure(attest(claim, target.id, late, "mismatch"), "AttestationWindowClosed");
      assert.deepEqual((await fetchClaim(claim)).finalStatus, { verified: {} });
    });
  });

  describe("slash", () => {
    it("Disputed, 3 Mismatch vs 1 Match: the Match voter loses half, burned", async () => {
      const { claim, voters } = await votedClaim("minority-match", [
        "mismatch",
        "mismatch",
        "mismatch",
        "match",
      ]);
      const [honest, , , liar] = voters as [Keypair, Keypair, Keypair, Keypair];

      await expectFailure(slash(claim, liar.publicKey), "ClaimNotFinalized");
      await waitForWindow(claim);
      await finalize(claim);
      assert.deepEqual((await fetchClaim(claim)).finalStatus, { disputed: {} });

      await expectFailure(slash(claim, honest.publicKey), "NotOnLosingSide");

      const accountBefore = await lamports(verifierPda(liar.publicKey));
      const signature = await slash(claim, liar.publicKey);

      assert.equal(await creditInTransaction(signature, INCINERATOR), HALF);
      console.log(
        `        incinerator: +${HALF} lamports in the slash tx; balance afterwards ${await lamports(INCINERATOR)}`,
      );
      assert.equal(await lamports(verifierPda(liar.publicKey)), accountBefore - HALF);
      const slashed = await fetchVerifier(liar.publicKey);
      assert.equal(slashed.stake.toNumber(), MIN_STAKE - HALF);
      assert.equal(slashed.slashedTotal.toNumber(), HALF);
      assert.isTrue(
        (await program.account.attestation.fetch(attestationPda(claim, liar.publicKey))).slashed,
      );
      assert.equal((await fetchVerifier(honest.publicKey)).stake.toNumber(), MIN_STAKE);

      await expectFailure(slash(claim, liar.publicKey), "AlreadySlashed");
      assert.equal((await fetchVerifier(liar.publicKey)).stake.toNumber(), MIN_STAKE - HALF);
    });

    it("a Mismatch minority is slashed when Match has the majority", async () => {
      const { claim, voters } = await finalized("minority-mismatch", [
        "match",
        "match",
        "mismatch",
      ]);
      await expectFailure(slash(claim, voters[0]!.publicKey), "NotOnLosingSide");
      await slash(claim, voters[2]!.publicKey);
      assert.equal((await fetchVerifier(voters[2]!.publicKey)).slashedTotal.toNumber(), HALF);
    });

    it("slashes nobody on a tie", async () => {
      const { claim, voters } = await finalized("tie", ["match", "mismatch"]);
      for (const voter of voters) {
        await expectFailure(slash(claim, voter.publicKey), "NotOnLosingSide");
        assert.equal((await fetchVerifier(voter.publicKey)).stake.toNumber(), MIN_STAKE);
      }
    });

    it("never slashes BuildFailed, and nobody on an unopposed claim", async () => {
      const { claim, voters } = await finalized("build-failed-slash", [
        "mismatch",
        "mismatch",
        "buildFailed",
      ]);
      assert.deepEqual((await fetchClaim(claim)).finalStatus, { rejected: {} });
      for (const voter of voters) {
        await expectFailure(slash(claim, voter.publicKey), "NotOnLosingSide");
      }
    });

    it("slashes an unbonding verifier, who then withdraws only the remainder", async () => {
      const { claim, voters } = await votedClaim("unbonding-slash", [
        "mismatch",
        "mismatch",
        "match",
      ]);
      const leaving = voters[2]!;
      const self = {
        authority: leaving.publicKey,
        config,
        verifier: verifierPda(leaving.publicKey),
      };
      await program.methods.requestUnstake().accountsPartial(self).signers([leaving]).rpc();
      const requested = (await fetchVerifier(leaving.publicKey)).unbondRequestedSlot.toNumber();

      await waitForWindow(claim);
      await finalize(claim);
      await slash(claim, leaving.publicKey);
      let state = await fetchVerifier(leaving.publicKey);
      assert.deepEqual(state.status, { unbonding: {} });
      assert.equal(state.stake.toNumber(), MIN_STAKE - HALF);

      await waitForSlot(connection, requested + UNBONDING);
      const before = await lamports(leaving.publicKey);
      await program.methods.withdrawStake().accountsPartial(self).signers([leaving]).rpc();
      assert.equal(await lamports(leaving.publicKey), before + MIN_STAKE - HALF);
      state = await fetchVerifier(leaving.publicKey);
      assert.equal(state.stake.toNumber(), 0);
      assert.equal(state.slashedTotal.toNumber(), HALF);
    });

    it("uses the claim's slash_bps, not a later config", async () => {
      const { claim, voters } = await finalized("bps-snapshot", ["mismatch", "mismatch", "match"]);
      await updateConfig({ slashBps: 10_000 });
      await slash(claim, voters[2]!.publicKey);
      await updateConfig();
      assert.equal((await fetchVerifier(voters[2]!.publicKey)).slashedTotal.toNumber(), HALF);
    });

    it("rejects mismatched accounts and another incinerator", async () => {
      const { claim, voters } = await finalized("accounts", ["mismatch", "mismatch", "match"]);
      const other = await votedClaim("accounts-other", ["match"]);
      const [honest, , liar] = voters as [Keypair, Keypair, Keypair];

      await expectFailure(
        slash(claim, liar.publicKey, {
          attestation: attestationPda(other.claim, other.voters[0]!.publicKey),
          verifier: verifierPda(other.voters[0]!.publicKey),
        }),
        "AttestationClaimMismatch",
      );
      await expectFailure(
        slash(claim, liar.publicKey, { verifier: verifierPda(honest.publicKey) }),
        "ConstraintSeeds",
      );
      await expectFailure(
        slash(claim, liar.publicKey, { incinerator: Keypair.generate().publicKey }),
        "NotIncinerator",
      );
      assert.equal((await fetchVerifier(liar.publicKey)).stake.toNumber(), MIN_STAKE);
      assert.equal((await fetchVerifier(honest.publicKey)).stake.toNumber(), MIN_STAKE);
    });
  });
});
