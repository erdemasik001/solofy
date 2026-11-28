// Read access to the registry through Anchor's coder, driven by the generated IDL.
import { Program, type IdlAccounts } from "@anchor-lang/core";
import { Connection, PublicKey } from "@solana/web3.js";
import idl from "./idl/solofy_registry.json" with { type: "json" };
import type { SolofyRegistry } from "./idl/solofy_registry.js";
import { configPda } from "./pda.js";
import { toHex } from "./sha256.js";
import type { Attestation, Claim, ClaimStatus, Config, Verdict, Verifier, VerifierStatus } from "./types.js";

export const REGISTRY_PROGRAM_ID = new PublicKey(idl.address);

/**
 * The IDL for a deployment at `programId`. The id also appears as the fixed address of an
 * instruction account, so every occurrence is replaced.
 */
export function idlFor(programId: PublicKey): SolofyRegistry {
  const text = JSON.stringify(idl).replaceAll(idl.address, programId.toBase58());
  return JSON.parse(text) as SolofyRegistry;
}

type Raw = IdlAccounts<SolofyRegistry>;
type Num = { toNumber(): number };

/** Anchor decodes a fieldless enum as `{ variantName: {} }`. */
function variant<T extends string>(value: object): T {
  const [name] = Object.keys(value);
  if (!name) throw new Error("Empty enum value");
  return name as T;
}

const num = (value: Num): number => value.toNumber();

export function normalizeConfig(address: PublicKey, raw: Raw["config"]): Config {
  return {
    address: address.toBase58(),
    admin: raw.admin.toBase58(),
    minStake: num(raw.minStake),
    quorum: raw.quorum,
    attestWindowSlots: num(raw.attestWindowSlots),
    unbondingSlots: num(raw.unbondingSlots),
    slashBps: raw.slashBps,
    heartbeatTtlSlots: num(raw.heartbeatTtlSlots),
  };
}

export function normalizeVerifier(address: PublicKey, raw: Raw["verifier"]): Verifier {
  const name = new TextDecoder().decode(new Uint8Array(raw.name)).replace(/\0+$/, "");
  return {
    address: address.toBase58(),
    authority: raw.authority.toBase58(),
    name,
    stake: num(raw.stake),
    status: variant<VerifierStatus>(raw.status),
    registeredSlot: num(raw.registeredSlot),
    lastHeartbeatSlot: num(raw.lastHeartbeatSlot),
    unbondRequestedSlot: num(raw.unbondRequestedSlot),
    attestCount: raw.attestCount,
    slashedTotal: num(raw.slashedTotal),
  };
}

export function normalizeClaim(address: PublicKey, raw: Raw["claim"]): Claim {
  return {
    address: address.toBase58(),
    targetProgram: raw.targetProgram.toBase58(),
    programData: raw.programData.toBase58(),
    deploySlot: num(raw.deploySlot),
    sourceHash: toHex(raw.sourceHash),
    requester: raw.requester.toBase58(),
    createdSlot: num(raw.createdSlot),
    quorum: raw.quorum,
    attestWindowSlots: num(raw.attestWindowSlots),
    slashBps: raw.slashBps,
    matchCount: raw.matchCount,
    mismatchCount: raw.mismatchCount,
    buildFailedCount: raw.buildFailedCount,
    status: variant<ClaimStatus>(raw.status),
    finalized: raw.finalized,
    finalStatus: raw.finalized ? variant<ClaimStatus>(raw.finalStatus) : null,
    firstAttestSlot: raw.firstAttestSlot ? num(raw.firstAttestSlot) : null,
    repoUrl: raw.repoUrl,
    commit: raw.commit,
    libraryName: raw.libraryName,
    mountPath: raw.mountPath,
    baseImage: raw.baseImage,
    otterPda: raw.otterPda ? raw.otterPda.toBase58() : null,
  };
}

export function normalizeAttestation(address: PublicKey, raw: Raw["attestation"]): Attestation {
  return {
    address: address.toBase58(),
    claim: raw.claim.toBase58(),
    verifier: raw.verifier.toBase58(),
    verdict: variant<Verdict>(raw.verdict),
    rebuiltHash: toHex(raw.rebuiltHash),
    onchainHash: toHex(raw.onchainHash),
    slot: num(raw.slot),
    slashed: raw.slashed,
  };
}

/** Offset of the first field after the 8-byte account discriminator. */
const FIRST_FIELD = 8;

export class Registry {
  readonly programId: PublicKey;
  /** The Anchor program, also usable to build instructions when given a signing provider. */
  readonly program: Program<SolofyRegistry>;

  constructor(
    readonly connection: Connection,
    programId: PublicKey = REGISTRY_PROGRAM_ID,
  ) {
    this.programId = programId;
    this.program = new Program<SolofyRegistry>(idlFor(programId), { connection });
  }

  async fetchConfig(): Promise<Config> {
    const address = configPda(this.programId);
    return normalizeConfig(address, await this.program.account.config.fetch(address));
  }

  async fetchVerifiers(): Promise<Verifier[]> {
    const all = await this.program.account.verifier.all();
    return all.map((a) => normalizeVerifier(a.publicKey, a.account));
  }

  async fetchClaim(address: PublicKey): Promise<Claim> {
    return normalizeClaim(address, await this.program.account.claim.fetch(address));
  }

  /** All claims, or only those about one program (`target_program` is the first field). */
  async fetchClaims(targetProgram?: PublicKey): Promise<Claim[]> {
    const filters = targetProgram
      ? [{ memcmp: { offset: FIRST_FIELD, bytes: targetProgram.toBase58() } }]
      : [];
    const all = await this.program.account.claim.all(filters);
    return all.map((a) => normalizeClaim(a.publicKey, a.account));
  }

  /** `claim` is the first field of an attestation. */
  async fetchAttestations(claim: PublicKey): Promise<Attestation[]> {
    const all = await this.program.account.attestation.all([
      { memcmp: { offset: FIRST_FIELD, bytes: claim.toBase58() } },
    ]);
    return all.map((a) => normalizeAttestation(a.publicKey, a.account)).sort((x, y) => x.slot - y.slot);
  }
}
