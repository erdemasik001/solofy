// The raw JSON-RPC calls behind a claim page, so a reader can check it without trusting this code.
import { PublicKey } from "@solana/web3.js";
import { PROGRAM_DATA_HEADER_LEN } from "./constants.js";
import type { Registry } from "./registry.js";
import type { Claim } from "./types.js";

export interface RpcCall {
  title: string;
  body: { jsonrpc: "2.0"; id: number; method: string; params: unknown[] };
  curl: string;
}

const shellQuote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/** `rpcUrl` appears in the output: pass a public endpoint, not one with an API key in it. */
export function buildReadItYourself(
  registry: Registry,
  claim: Pick<Claim, "address" | "targetProgram" | "programData">,
  rpcUrl: string,
): RpcCall[] {
  // The attestation discriminator comes from the IDL through Anchor's coder.
  const discriminator = registry.program.coder.accounts.memcmp("attestation");
  const calls: [string, string, unknown[]][] = [
    ["Claim account", "getAccountInfo", [claim.address, { encoding: "base64" }]],
    [
      "Attestations for this claim",
      "getProgramAccounts",
      [
        registry.programId.toBase58(),
        {
          encoding: "base64",
          filters: [
            { memcmp: { offset: discriminator.offset ?? 0, bytes: discriminator.bytes } },
            { memcmp: { offset: 8, bytes: new PublicKey(claim.address).toBase58() } },
          ],
        },
      ],
    ],
    ["Target program account", "getAccountInfo", [claim.targetProgram, { encoding: "jsonParsed" }]],
    [
      "ProgramData header: bytes 4..12 are the current deploy slot (u64 LE)",
      "getAccountInfo",
      [claim.programData, { encoding: "base64", dataSlice: { offset: 0, length: PROGRAM_DATA_HEADER_LEN } }],
    ],
  ];
  return calls.map(([title, method, params], i) => {
    const body = { jsonrpc: "2.0" as const, id: i + 1, method, params };
    const curl = `curl -s ${shellQuote(rpcUrl)} -H 'content-type: application/json' -d ${shellQuote(JSON.stringify(body))}`;
    return { title, body, curl };
  });
}
