// Plain shapes for registry accounts: base58 strings, numbers and lowercase hex.

export type ClaimStatus = "pending" | "verified" | "disputed" | "rejected";
export type Verdict = "match" | "mismatch" | "buildFailed";
export type VerifierStatus = "active" | "unbonding" | "exited";

export interface Config {
  address: string;
  admin: string;
  minStake: number;
  quorum: number;
  attestWindowSlots: number;
  unbondingSlots: number;
  slashBps: number;
  heartbeatTtlSlots: number;
}

export interface Verifier {
  address: string;
  authority: string;
  name: string;
  stake: number;
  status: VerifierStatus;
  registeredSlot: number;
  lastHeartbeatSlot: number;
  unbondRequestedSlot: number;
  attestCount: number;
  slashedTotal: number;
}

export interface Claim {
  address: string;
  targetProgram: string;
  programData: string;
  deploySlot: number;
  sourceHash: string;
  requester: string;
  createdSlot: number;
  quorum: number;
  attestWindowSlots: number;
  slashBps: number;
  matchCount: number;
  mismatchCount: number;
  buildFailedCount: number;
  status: ClaimStatus;
  finalized: boolean;
  /** `null` until the claim is finalized. */
  finalStatus: ClaimStatus | null;
  firstAttestSlot: number | null;
  repoUrl: string;
  commit: string;
  libraryName: string;
  mountPath: string;
  baseImage: string | null;
  /** Not covered by the source hash. Informational only. */
  otterPda: string | null;
}

export interface Attestation {
  address: string;
  claim: string;
  /** The verifier's authority key. */
  verifier: string;
  verdict: Verdict;
  rebuiltHash: string;
  onchainHash: string;
  slot: number;
  slashed: boolean;
}
