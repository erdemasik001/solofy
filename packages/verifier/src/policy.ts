// Decides, before anything is cloned, whether a claim's source may be built at all. Every field of
// a claim is chosen by whoever created it and must be treated as hostile.
import type { Claim } from "@solofy/core";

export interface PolicyConfig {
  repoAllowlist: readonly string[];
  baseImageAllowlist: readonly string[];
}

export type PolicyResult = { ok: true } | { ok: false; reason: string };

const canonicalRepo = (url: string) => url.replace(/\/+$/, "").replace(/\.git$/, "");
const LIBRARY_NAME = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/;
const PATH_SEGMENT = /^[A-Za-z0-9_.][A-Za-z0-9_.-]*$/;
const PINNED_IMAGE = /@sha256:[0-9a-f]{64}$/;

/** A relative path inside the repository: no `..`, no leading `/` or `-`, no `:` for docker. */
export function isSafeMountPath(path: string): boolean {
  if (path === "") return true;
  return path.split("/").every((segment) => segment !== ".." && PATH_SEGMENT.test(segment));
}

export function checkPolicy(
  claim: Pick<Claim, "repoUrl" | "commit" | "libraryName" | "mountPath" | "baseImage">,
  config: PolicyConfig,
): PolicyResult {
  const no = (reason: string) => ({ ok: false, reason }) as const;
  const allowed = config.repoAllowlist.map(canonicalRepo);
  if (!allowed.includes(canonicalRepo(claim.repoUrl))) return no("repository_not_allowlisted");
  if (!/^[0-9a-f]{40}$/.test(claim.commit)) return no("invalid_commit");
  if (!LIBRARY_NAME.test(claim.libraryName)) return no("unsafe_library_name");
  if (!isSafeMountPath(claim.mountPath)) return no("unsafe_mount_path");
  // A custom build image decides what binary comes out, so whoever picks it could forge a match
  // for any source. Only images the operator pinned by digest are accepted; by default none are,
  // and solana-verify chooses one of its own pinned images.
  if (claim.baseImage !== null) {
    if (!PINNED_IMAGE.test(claim.baseImage) || !config.baseImageAllowlist.includes(claim.baseImage)) {
      return no("base_image_not_allowlisted");
    }
  }
  return { ok: true };
}
