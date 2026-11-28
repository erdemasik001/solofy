import * as anchor from "@anchor-lang/core";
import { assert } from "chai";
import { expectFailure, fundedKeypair, waitForSlot } from "./helpers";
import {
  MIN_STAKE,
  PARAMS,
  Source,
  TARGET_SO,
  WINDOW,
  registryFixture,
  sourceFor,
  sourceHash,
} from "./fixture";

const { Keypair, SystemProgram } = anchor.web3;
const { BN } = anchor;
type Keypair = anchor.web3.Keypair;
type PublicKey = anchor.web3.PublicKey;

describe("solofy_registry: claims, attestations and consensus", () => {
  const {
    program, connection, admin, programDataOf, verifierPda, attestationPda, config, solana,
    readProgramData, deployTarget, updateConfig, newVerifier, createClaim, attest, fetchClaim,
    assertTally, ensureConfig, cleanup,
  } = registryFixture();

  let target: { id: PublicKey; slot: number };
  let a: Keypair;
  let b: Keypair;
  let c: Keypair;

  const newClaim = (label: string) =>
    createClaim({ target: target.id, deploySlot: target.slot, source: sourceFor(label) });

  before(async () => {
    await ensureConfig();
    target = await deployTarget();
    [a, b, c] = [await newVerifier(), await newVerifier(), await newVerifier()];
  });

  after(cleanup);

  describe("create_claim", () => {
    it("reads the deployment on-chain and stores the source and the rules", async () => {
      const source = { ...sourceFor("fields"), baseImage: "example/image@sha256:abc" };
      const claim = await createClaim({ target: target.id, deploySlot: target.slot, source });
      const account = await fetchClaim(claim);

      assert.isTrue(account.targetProgram.equals(target.id));
      assert.isTrue(account.programData.equals(programDataOf(target.id)));
      assert.equal(account.deploySlot.toNumber(), (await readProgramData(target.id)).slot);
      assert.deepEqual(account.sourceHash, [...sourceHash(source)]);
      assert.isTrue(account.requester.equals(admin));
      assert.equal(account.quorum, 2);
      assert.equal(account.attestWindowSlots.toNumber(), WINDOW);
      assert.equal(account.slashBps, PARAMS.slashBps);
      assert.isNull(account.firstAttestSlot);
      assert.isFalse(account.finalized);
      assert.deepEqual(
        {
          repoUrl: account.repoUrl,
          commit: account.commit,
          libraryName: account.libraryName,
          mountPath: account.mountPath,
          baseImage: account.baseImage,
        },
        source,
      );
      await assertTally(claim, "pending", [0, 0, 0]);
    });

    it("rejects a second claim for the same deployment and source", async () => {
      await newClaim("duplicate");
      await expectFailure(newClaim("duplicate"), "already in use");
    });

    it("rejects a source_hash that does not match the fields", async () => {
      await expectFailure(
        createClaim({
          target: target.id,
          deploySlot: target.slot,
          source: sourceFor("hash-a"),
          hash: sourceHash(sourceFor("hash-b")),
        }),
        "SourceHashMismatch",
      );
    });

    it("rejects invalid source fields", async () => {
      const base = sourceFor("invalid");
      const cases: [Partial<Source>, string][] = [
        [{ repoUrl: "" }, "EmptyRepoUrl"],
        [{ repoUrl: "r".repeat(201) }, "SourceFieldTooLong"],
        [{ commit: base.commit.toUpperCase() }, "InvalidCommit"],
        [{ commit: base.commit.slice(1) }, "InvalidCommit"],
        [{ mountPath: "a\0b" }, "SourceFieldHasNul"],
        [{ baseImage: "" }, "EmptyBaseImage"],
      ];
      for (const [change, expected] of cases) {
        await expectFailure(
          createClaim({
            target: target.id,
            deploySlot: target.slot,
            source: { ...base, ...change },
          }),
          expected,
        );
      }
    });

    it("rejects a deploy slot chosen by the requester", async () => {
      await expectFailure(
        createClaim({
          target: target.id,
          deploySlot: target.slot - 1,
          source: sourceFor("wrong-slot"),
        }),
        "DeploySlotMismatch",
      );
    });

    it("rejects another program's ProgramData", async () => {
      await expectFailure(
        createClaim({
          target: target.id,
          deploySlot: target.slot,
          source: sourceFor("wrong-programdata"),
          programData: programDataOf(program.programId),
        }),
        "ProgramDataMismatch",
      );
    });

    it("rejects targets outside the upgradeable loader", async () => {
      await expectFailure(
        createClaim({
          target: SystemProgram.programId,
          deploySlot: 0,
          source: sourceFor("native"),
          programData: programDataOf(target.id),
        }),
        "UnsupportedLoader",
      );
    });

    it("rejects a loader account that is not a program", async () => {
      await expectFailure(
        createClaim({
          target: programDataOf(target.id),
          deploySlot: 0,
          source: sourceFor("not-a-program"),
        }),
        "NotAProgram",
      );
    });

    it("rejects a program that has been closed", async () => {
      const doomed = await deployTarget();
      solana("program", "close", doomed.id.toBase58(), "--bypass-warning");
      await expectFailure(
        createClaim({ target: doomed.id, deploySlot: doomed.slot, source: sourceFor("closed") }),
        "ProgramClosed",
      );
    });
  });

  describe("attest and consensus", () => {
    it("2 × Match → Verified", async () => {
      const claim = await newClaim("verified");
      const countBefore = (await program.account.verifier.fetch(verifierPda(a.publicKey)))
        .attestCount;

      await attest(claim, target.id, a, "match");
      await assertTally(claim, "pending", [1, 0, 0]);
      const first = (await fetchClaim(claim)).firstAttestSlot!.toNumber();
      await attest(claim, target.id, b, "match");
      await assertTally(claim, "verified", [2, 0, 0]);
      assert.equal(
        (await fetchClaim(claim)).firstAttestSlot!.toNumber(),
        first,
        "only the first attestation starts the window",
      );

      const record = await program.account.attestation.fetch(attestationPda(claim, a.publicKey));
      assert.isTrue(record.claim.equals(claim));
      assert.isTrue(record.verifier.equals(a.publicKey));
      assert.deepEqual(record.verdict, { match: {} });
      assert.deepEqual(record.rebuiltHash, [...Buffer.alloc(32, 1)]);
      assert.deepEqual(record.onchainHash, [...Buffer.alloc(32, 1)]);
      assert.equal(record.slot.toNumber(), first);
      assert.isFalse(record.slashed);
      assert.equal(
        (await program.account.verifier.fetch(verifierPda(a.publicKey))).attestCount,
        countBefore + 1,
      );
    });

    it("2 × Match + 1 × Mismatch → Disputed", async () => {
      const claim = await newClaim("disputed");
      await attest(claim, target.id, a, "match");
      await attest(claim, target.id, b, "match");
      await assertTally(claim, "verified", [2, 0, 0]);
      await attest(claim, target.id, c, "mismatch");
      await assertTally(claim, "disputed", [2, 1, 0]);
    });

    it("2 × Mismatch → Rejected", async () => {
      const claim = await newClaim("rejected");
      await attest(claim, target.id, a, "mismatch");
      await assertTally(claim, "pending", [0, 1, 0]);
      await attest(claim, target.id, b, "mismatch");
      await assertTally(claim, "rejected", [0, 2, 0]);
    });

    it("BuildFailed is counted but supports neither side", async () => {
      const claim = await newClaim("build-failed");
      await attest(claim, target.id, a, "buildFailed");
      await attest(claim, target.id, b, "buildFailed");
      await assertTally(claim, "pending", [0, 0, 2]);
      await attest(claim, target.id, c, "match");
      await assertTally(claim, "pending", [1, 0, 2]);
    });

    it("rejects a second attestation, even with another verdict", async () => {
      const claim = await newClaim("twice");
      await attest(claim, target.id, a, "match");
      await expectFailure(attest(claim, target.id, a, "mismatch"), "already in use");
      await assertTally(claim, "pending", [1, 0, 0]);
    });

    it("closes the window, and later config changes do not reopen it or change quorum", async () => {
      const shortWindow = 10;
      await updateConfig({ attestWindowSlots: new BN(shortWindow) });
      const claim = await newClaim("window");
      // The claim keeps the 10-slot window and quorum 2 although the config changes now.
      await updateConfig({
        attestWindowSlots: new BN(10_000),
        unbondingSlots: new BN(20_000),
        quorum: 1,
      });
      await attest(claim, target.id, a, "match");
      await assertTally(claim, "pending", [1, 0, 0]);

      const first = (await fetchClaim(claim)).firstAttestSlot!.toNumber();
      await waitForSlot(connection, first + shortWindow);
      await expectFailure(attest(claim, target.id, b, "match"), "AttestationWindowClosed");
      await assertTally(claim, "pending", [1, 0, 0]);
      await updateConfig();
    });

    it("rejects an unbonding verifier", async () => {
      const claim = await newClaim("unbonding");
      const leaving = await newVerifier();
      await program.methods
        .requestUnstake()
        .accountsPartial({
          authority: leaving.publicKey,
          config,
          verifier: verifierPda(leaving.publicKey),
        })
        .signers([leaving])
        .rpc();
      await expectFailure(attest(claim, target.id, leaving, "match"), "VerifierNotActive");
      await assertTally(claim, "pending", [0, 0, 0]);
    });

    it("rejects a verifier whose stake is below the current minimum", async () => {
      const claim = await newClaim("min-stake");
      await updateConfig({ minStake: new BN(MIN_STAKE + 1) });
      await expectFailure(attest(claim, target.id, a, "match"), "StakeBelowMinimum");
      await updateConfig();
      await assertTally(claim, "pending", [0, 0, 0]);
    });

    it("rejects a signer that is not a registered verifier", async () => {
      const claim = await newClaim("unregistered");
      const stranger = await fundedKeypair(connection);
      await expectFailure(attest(claim, target.id, stranger, "match"), "AccountNotInitialized");
    });

    it("rejects a program_data or target that is not the claim's", async () => {
      const claim = await newClaim("wrong-accounts");
      await expectFailure(
        attest(claim, target.id, a, "match", { programData: programDataOf(program.programId) }),
        "ProgramDataMismatch",
      );
      await expectFailure(
        attest(claim, target.id, a, "match", { targetProgram: program.programId }),
        "ProgramDataMismatch",
      );
      await assertTally(claim, "pending", [0, 0, 0]);
    });
  });

  describe("upgrades", () => {
    it("rejects attestations after a real upgrade, even with identical bytes", async () => {
      const upgraded = await deployTarget();
      const source = sourceFor("upgrade");
      const claim = await createClaim({ target: upgraded.id, deploySlot: upgraded.slot, source });
      await attest(claim, upgraded.id, a, "match");
      const before = await readProgramData(upgraded.id);

      solana("program", "deploy", TARGET_SO, "--program-id", upgraded.id.toBase58(),
        "--upgrade-authority", process.env.ANCHOR_WALLET!);

      const after = await readProgramData(upgraded.id);
      console.log(`        ProgramData slot ${before.slot} → ${after.slot}`);
      assert.isAbove(after.slot, before.slot);
      assert.isTrue(after.bytes.equals(before.bytes), "this upgrade keeps the same bytes");

      await expectFailure(attest(claim, upgraded.id, b, "match"), "TargetUpgraded");
      await assertTally(claim, "pending", [1, 0, 0]);
      assert.equal((await fetchClaim(claim)).deploySlot.toNumber(), before.slot);

      await waitForSlot(connection, after.slot + 1);
      await expectFailure(
        createClaim({ target: upgraded.id, deploySlot: before.slot, source: sourceFor("stale") }),
        "DeploySlotMismatch",
      );
      const fresh = await createClaim({ target: upgraded.id, deploySlot: after.slot, source });
      assert.isFalse(fresh.equals(claim), "the new deployment gets its own claim");
      await attest(fresh, upgraded.id, a, "match");
      await attest(fresh, upgraded.id, b, "match");
      await assertTally(fresh, "verified", [2, 0, 0]);
    });
  });
});
