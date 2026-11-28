// Shared setup for the claim and settlement suites. Not a test file: it declares no tests.
import * as anchor from "@anchor-lang/core";
import { Program } from "@anchor-lang/core";
import { assert } from "chai";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SolofyRegistry } from "../target/types/solofy_registry";
import { confirmedProvider, fundedKeypair, waitForSlot } from "./helpers";

const { Keypair, PublicKey, LAMPORTS_PER_SOL } = anchor.web3;
const { BN } = anchor;
type Keypair = anchor.web3.Keypair;
type PublicKey = anchor.web3.PublicKey;

export const BPF_LOADER_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
export const TARGET_SO = "target/test-programs/target_hello.so";
/** Offset of the program bytes in a ProgramData account. */
export const PROGRAM_DATA_HEADER = 45;

export const MIN_STAKE = LAMPORTS_PER_SOL / 2;
// Long enough to send several attestations inside one window.
export const WINDOW = 60;
export const PARAMS = {
  minStake: new BN(MIN_STAKE),
  quorum: 2,
  attestWindowSlots: new BN(WINDOW),
  unbondingSlots: new BN(WINDOW * 2),
  slashBps: 5000,
  heartbeatTtlSlots: new BN(750),
};

export type VerdictName = "match" | "mismatch" | "buildFailed";
/** The argument types come from the IDL through Anchor. */
type VerdictArg = Parameters<Program<SolofyRegistry>["methods"]["attest"]>[0];
type ClaimStatusValue = Awaited<
  ReturnType<Program<SolofyRegistry>["account"]["claim"]["fetch"]>
>["status"];

export const verdictArg = (name: VerdictName) => ({ [name]: {} }) as unknown as VerdictArg;

export interface Source {
  repoUrl: string;
  commit: string;
  libraryName: string;
  mountPath: string;
  baseImage: string | null;
}

/** A distinct source per label, so every scenario gets its own claim. */
export const sourceFor = (label: string): Source => ({
  repoUrl: "https://github.com/erdemasik001/solofy",
  commit: createHash("sha1").update(label).digest("hex"),
  libraryName: "target_hello",
  mountPath: "examples/target-hello",
  baseImage: null,
});

/** Independent implementation of the on-chain source hash. */
export const sourceHash = (s: Source): Buffer =>
  createHash("sha256")
    .update(
      [s.repoUrl, s.commit, s.libraryName, s.mountPath, s.baseImage ?? ""].join("\0"),
    )
    .digest();

/** Call once inside a `describe`. `params` is the config the suite runs with. */
export function registryFixture(params: typeof PARAMS = PARAMS) {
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
      .updateConfig({ ...params, ...change })
      .accountsPartial({ admin, config })
      .rpc();

  async function newVerifier(): Promise<Keypair> {
    const keypair = await fundedKeypair(connection);
    await program.methods
      .registerVerifier([...Buffer.alloc(32)], params.minStake)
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
    assert.deepEqual(account.status, { [status]: {} } as unknown as ClaimStatusValue);
    assert.deepEqual(
      [account.matchCount, account.mismatchCount, account.buildFailedCount],
      [matches, mismatches, failed],
    );
  }

  /** Creates the config if this suite runs first, then sets it to the suite's parameters. */
  async function ensureConfig(): Promise<void> {
    if ((await connection.getAccountInfo(config)) === null) {
      await program.methods
        .initializeConfig(params)
        .accountsPartial({
          admin,
          config,
          program: program.programId,
          programData: programDataOf(program.programId),
        })
        .rpc();
    }
    await updateConfig();
  }

  const cleanup = () => rmSync(workdir, { recursive: true, force: true });

  return {
    program, connection, admin, config, pda, programDataOf, verifierPda, attestationPda,
    claimPda, solana, readProgramData, deployTarget, updateConfig, newVerifier, createClaim,
    attest, fetchClaim, assertTally, ensureConfig, cleanup,
  };
}
