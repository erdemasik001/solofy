// OtterSec's verify API (https://verify.osec.io) only covers mainnet: for a devnet program it
// answers `is_verified: false`, which is indistinguishable from a real "not verified". So other
// clusters are never queried. See docs/spike.md section 6.

export const OTTERSEC_API = "https://verify.osec.io";

export type Cluster = "mainnet-beta" | "devnet" | "testnet" | "localnet";

export type OtterSecStatus =
  | {
      status: "verified" | "not_verified";
      onChainHash: string;
      executableHash: string;
      repoUrl: string;
      commit: string;
      url: string;
    }
  | { status: "unknown"; reason: "mainnet_only" | "timeout" | "http_error" | "invalid_response" | "network_error"; url: string | null };

export interface OtterSecOptions {
  cluster: Cluster;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export async function getOtterSecStatus(
  programId: string,
  options: OtterSecOptions,
): Promise<OtterSecStatus> {
  if (options.cluster !== "mainnet-beta") {
    return { status: "unknown", reason: "mainnet_only", url: null };
  }
  const url = `${OTTERSEC_API}/status/${encodeURIComponent(programId)}`;
  const unknown = (reason: "timeout" | "http_error" | "invalid_response" | "network_error") =>
    ({ status: "unknown", reason, url }) as const;

  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(url, {
      signal: AbortSignal.timeout(options.timeoutMs ?? 8_000),
    });
  } catch (error) {
    return unknown((error as Error).name === "TimeoutError" ? "timeout" : "network_error");
  }
  if (!response.ok) return unknown("http_error");

  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    return unknown((error as Error).name === "TimeoutError" ? "timeout" : "invalid_response");
  }
  if (typeof body !== "object" || body === null) return unknown("invalid_response");
  const data = body as Record<string, unknown>;
  const text = (key: string) => (typeof data[key] === "string" ? (data[key] as string) : null);
  const [onChainHash, executableHash, repoUrl, commit] = [
    text("on_chain_hash"),
    text("executable_hash"),
    text("repo_url"),
    text("commit"),
  ];
  if (
    typeof data["is_verified"] !== "boolean" ||
    onChainHash === null ||
    executableHash === null ||
    repoUrl === null ||
    commit === null
  ) {
    return unknown("invalid_response");
  }
  return {
    status: data["is_verified"] ? "verified" : "not_verified",
    onChainHash,
    executableHash,
    repoUrl,
    commit,
    url,
  };
}
