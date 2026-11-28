import * as anchor from "@anchor-lang/core";
import { Program } from "@anchor-lang/core";
import { assert } from "chai";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SolofyRegistry } from "../target/types/solofy_registry";
import { confirmedProvider, expectFailure, fundedKeypair, waitForSlot } from "./helpers";

const { Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL } = anchor.web3;
const { BN } = anchor;
type Keypair = anchor.web3.Keypair;
type PublicKey = anchor.web3.PublicKey;

const BPF_LOADER_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const TARGET_SO = "target/test-programs/target_hello.so";
/** Offset of the program bytes in a ProgramData account. */
const PROGRAM_DATA_HEADER = 45;

const MIN_STAKE = LAMPORTS_PER_SOL / 2;
// Long enough to send several attestations inside one window.
const WINDOW = 60;
const PARAMS = {
  minStake: new BN(MIN_STAKE),
  quorum: 2,
  attestWindowSlots: new BN(WINDOW),
  unbondingSlots: new BN(WINDOW * 2),
  slashBps: 5000,
  heartbeatTtlSlots: new BN(750),
};

type VerdictName = "match" | "mismatch" | "buildFailed";
const verdictArg = (name: VerdictName) =>
  ({ [name]: {} }) as { match: object } | { mismatch: object } | { buildFailed: object };

interface Source {
  repoUrl: string;
  commit: string;
  libraryName: string;
  mountPath: string;
  baseImage: string | null;
}

/** A distinct source per label, so every scenario gets its own claim. */
const sourceFor = (label: string): Source => ({
  repoUrl: "https://github.com/erdemasik001/solofy",
  commit: createHash("sha1").update(label).digest("hex"),
  libraryName: "target_hello",
  mountPath: "examples/target-hello",
  baseImage: null,
});

/** Independent implementation of the on-chain source hash. */
const sourceHash = (s: Source): Buffer =>
  createHash("sha256")
    .update(
      [s.repoUrl, s.commit, s.libraryName, s.mountPath, s.baseImage ?? ""].join("\0"),
    )
    .digest();

describe("solofy_registry: claims, attestations and consensus", () => {
  const provider = confirmedProvider();
  const program = anchor.workspace.solofy_registry as Program<SolofyRegistry>;
  const connection = provider.connection;
  const admin = provider.wallet.publicKey;

  const pda = (seeds: Buffer[], programId = program.programId) =>
    PublicKey.findProgramAddressSync(seeds, programId)[0];
  const config = pda([Buffer.from("config")]);
  const programDataOf = (id: PublicKey) => pda([id.toBuffer()], BPF_LOADER_UPGRADEABLE);
  const verifierPda = (authority: PublicKey) =>
    pda([Buffer.from("verifier"), authority.toBuffer()]);
  const attestationPda = (claim: PublicKey, authority: PublicKey) =>
    pda([Buffer.from("attestation"), claim.toBuffer(), authority.toBuffer()]);
  const claimPda = (target: PublicKey, deploySlot: number, hash: Buffer) =>
    pda([
      Buffer.from("claim"),
      target.toBuffer(),
      new BN(deploySlot).toArrayLike(Buffer, "le", 8),
      hash,
    ]);

  const workdir = mkdtempSync(join(tmpdir(), "solofy-test-"));

  /** Runs the Solana CLI against the test validator with the provider wallet as payer. */
  function solana(...args: string[]): string {
    return execFileSync(
      "solana",
      [
        ...args,
        "--url",
        connection.rpcEndpoint,
        "--keypair",
        process.env.ANCHOR_WALLET!,
        "--commitment",
        "confirmed",
      ],
      { encoding: "utf8" },
    );
  }

  /** The ProgramData slot and program bytes, parsed here from the raw account. */
  async function readProgramData(target: PublicKey) {
    const account = await connection.getAccountInfo(programDataOf(target), "confirmed");
    assert.isNotNull(account, "ProgramData account not found");
    assert.equal(account!.data.readUInt32LE(0), 3, "not a ProgramData account");
    return {
      slot: Number(account!.data.readBigUInt64LE(4)),
      bytes: account!.data.subarray(PROGRAM_DATA_HEADER),
    };
  }

  /** Deploys a real upgradeable program with the Solana CLI. */
  async function deployTarget(): Promise<{ id: PublicKey; slot: number }> {
    const keypair = Keypair.generate();
    const path = join(workdir, `${keypair.publicKey.toBase58()}.json`);
    writeFileSync(path, JSON.stringify([...keypair.secretKey]));
    solana("program", "deploy", TARGET_SO, "--program-id", path);
    const { slot } = await readProgramData(keypair.publicKey);
    await waitForSlot(connection, slot + 1);
    return { id: keypair.publicKey, slot };
  }

  const updateConfig = (change: Partial<typeof PARAMS> = {}) =>
    program.methods
      .updateConfig({ ...PARAMS, ...change })
      .accountsPartial({ admin, config })
      .rpc();

  async function newVerifier(): Promise<Keypair> {
    const keypair = await fundedKeypair(connection);
    await program.methods
      .registerVerifier([...Buffer.alloc(32)], new BN(MIN_STAKE))
      .accountsPartial({
        authority: keypair.publicKey,
        config,
        verifier: verifierPda(keypair.publicKey),
      })
      .signers([keypair])
      .rpc();
    return keypair;
  }

  interface ClaimRequest {
    target: PublicKey;
    deploySlot: number;
    source: Source;
    hash?: Buffer;
    programData?: PublicKey;
  }

  async function createClaim(request: ClaimRequest): Promise<PublicKey> {
    const hash = request.hash ?? sourceHash(request.source);
    const claim = claimPda(request.target, request.deploySlot, hash);
    await program.methods
      .createClaim(request.source, [...hash], new BN(request.deploySlot), null)
      .accountsPartial({
        requester: admin,
        config,
        claim,
        targetProgram: request.target,
        programData: request.programData ?? programDataOf(request.target),
      })
      .rpc();
    return claim;
  }

  function attest(
    claim: PublicKey,
    target: PublicKey,
    verifier: Keypair,
    verdict: VerdictName,
    overrides: { targetProgram?: PublicKey; programData?: PublicKey } = {},
  ) {
    const rebuilt = Buffer.alloc(32, verdict === "match" ? 1 : 2);
    return program.methods
      .attest(verdictArg(verdict), [...rebuilt], [...Buffer.alloc(32, 1)])
      .accountsPartial({
        authority: verifier.publicKey,
        config,
        verifier: verifierPda(verifier.publicKey),
        claim,
        attestation: attestationPda(claim, verifier.publicKey),
        targetProgram: overrides.targetProgram ?? target,
        programData: overrides.programData ?? programDataOf(target),
      })
      .signers([verifier])
      .rpc();
  }

  const fetchClaim = (claim: PublicKey) => program.account.claim.fetch(claim);

  async function assertTally(
    claim: PublicKey,
    status: "pending" | "verified" | "disputed" | "rejected",
    [matches, mismatches, failed]: [number, number, number],
  ) {
    const account = await fetchClaim(claim);
    assert.deepEqual(account.status, { [status]: {} });
    assert.deepEqual(
      [account.matchCount, account.mismatchCount, account.buildFailedCount],
      [matches, mismatches, failed],
    );
  }

  let target: { id: PublicKey; slot: number };
  let a: Keypair;
  let b: Keypair;
  let c: Keypair;

  const newClaim = (label: string) =>
    createClaim({ target: target.id, deploySlot: target.slot, source: sourceFor(label) });

  before(async () => {
    if ((await connection.getAccountInfo(config)) === null) {
      await program.methods
        .initializeConfig(PARAMS)
        .accountsPartial({
          admin,
          config,
          program: program.programId,
          programData: programDataOf(program.programId),
        })
        .rpc();
    }
    await updateConfig();
    target = await deployTarget();
    [a, b, c] = [await newVerifier(), await newVerifier(), await newVerifier()];
  });

  after(() => rmSync(workdir, { recursive: true, force: true }));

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
