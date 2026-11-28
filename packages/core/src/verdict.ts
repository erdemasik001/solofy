// The registry's consensus rule, applied client-side to the verifiers a reader trusts.
//
// The result can differ from the on-chain status:
// - on-chain counts every verifier that was active when it attested; this counts only trusted ones,
// - so untrusted votes (for example a dishonest verifier) can make a claim `disputed` on-chain while
//   the trusted subset still agrees, or make it `verified` on-chain without enough trusted votes,
// - the default trusted list reflects verifiers *now*: if a verifier unbonds or is slashed below the
//   minimum later, its old votes stop counting here, while the on-chain status never changes.
import type { Attestation, Claim, ClaimStatus, Config, Verifier } from "./types.js";

/** Mirrors `compute_status` in the program. `BuildFailed` votes for neither side. */
export function computeStatus(matches: number, mismatches: number, quorum: number): ClaimStatus {
  if (matches > 0 && mismatches > 0) return "disputed";
  if (matches >= quorum && mismatches === 0) return "verified";
  if (mismatches >= quorum && matches === 0) return "rejected";
  return "pending";
}

/** The default trusted list: authorities of active verifiers with at least the minimum stake. */
export function defaultTrustedVerifiers(
  verifiers: readonly Verifier[],
  config: Pick<Config, "minStake">,
): Set<string> {
  return new Set(
    verifiers
      .filter((v) => v.status === "active" && v.stake >= config.minStake)
      .map((v) => v.authority),
  );
}

export interface ClientVerdict {
  status: ClaimStatus;
  matchCount: number;
  mismatchCount: number;
  buildFailedCount: number;
  trusted: Attestation[];
  untrusted: Attestation[];
  onChainStatus: ClaimStatus;
  differsFromOnChain: boolean;
}

/** `quorum` is the claim's own, fixed when it was created. */
export function computeVerdict(
  claim: Pick<Claim, "address" | "quorum" | "status">,
  attestations: readonly Attestation[],
  trustedSet: ReadonlySet<string>,
): ClientVerdict {
  const own = attestations.filter((a) => a.claim === claim.address);
  const trusted = own.filter((a) => trustedSet.has(a.verifier));
  const count = (verdict: Attestation["verdict"]) =>
    trusted.filter((a) => a.verdict === verdict).length;
  const matchCount = count("match");
  const mismatchCount = count("mismatch");
  const status = computeStatus(matchCount, mismatchCount, claim.quorum);
  return {
    status,
    matchCount,
    mismatchCount,
    buildFailedCount: count("buildFailed"),
    trusted,
    untrusted: own.filter((a) => !trustedSet.has(a.verifier)),
    onChainStatus: claim.status,
    differsFromOnChain: status !== claim.status,
  };
}

/** A claim stops describing the program once it is redeployed. */
export const isStale = (claim: Pick<Claim, "deploySlot">, currentDeploySlot: number): boolean =>
  claim.deploySlot !== currentDeploySlot;
