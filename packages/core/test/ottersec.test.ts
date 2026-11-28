import { describe, expect, it, vi } from "vitest";
import { getOtterSecStatus } from "../src/index.js";

const body = {
  is_verified: true,
  message: "On chain program verified",
  on_chain_hash: "aa",
  executable_hash: "aa",
  repo_url: "https://github.com/x/y",
  commit: "c",
};
const respond = (value: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(value), { status })) as unknown as typeof fetch;
const mainnet = (fetcher: typeof fetch) =>
  getOtterSecStatus("Prog", { cluster: "mainnet-beta", fetch: fetcher });

describe("getOtterSecStatus", () => {
  it("never calls the API outside mainnet", async () => {
    const fetcher = respond(body);
    for (const cluster of ["devnet", "testnet", "localnet"] as const) {
      expect(await getOtterSecStatus("Prog", { cluster, fetch: fetcher })).toEqual({
        status: "unknown",
        reason: "mainnet_only",
        url: null,
      });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("reports verified and not verified on mainnet", async () => {
    expect(await mainnet(respond(body))).toMatchObject({
      status: "verified",
      onChainHash: "aa",
      url: "https://verify.osec.io/status/Prog",
    });
    expect(await mainnet(respond({ ...body, is_verified: false }))).toMatchObject({
      status: "not_verified",
    });
  });

  it("is unknown on an HTTP error, bad JSON or an unexpected shape", async () => {
    expect(await mainnet(respond(body, 500))).toMatchObject({ reason: "http_error" });
    const html = (async () => new Response("<html>")) as unknown as typeof fetch;
    expect(await mainnet(html)).toMatchObject({ reason: "invalid_response" });
    expect(await mainnet(respond({ is_verified: "yes" }))).toMatchObject({
      reason: "invalid_response",
    });
    expect(await mainnet(respond(null))).toMatchObject({ reason: "invalid_response" });
  });

  it("is unknown on a network failure", async () => {
    const broken = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    expect(await mainnet(broken)).toMatchObject({ status: "unknown", reason: "network_error" });
  });

  it("is unknown when the request times out", async () => {
    const hanging = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
      })) as unknown as typeof fetch;
    const result = await getOtterSecStatus("Prog", {
      cluster: "mainnet-beta",
      fetch: hanging,
      timeoutMs: 20,
    });
    expect(result).toMatchObject({ status: "unknown", reason: "timeout" });
  });
});
