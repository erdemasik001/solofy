import { readFileSync } from "node:fs";
import { PublicKey } from "@solana/web3.js";

export interface RawAccount {
  address: string;
  owner: string;
  lamports: number;
  data: string;
}

export const fixture = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8")) as T;

export const deployments = JSON.parse(
  readFileSync(new URL("../../../deployments/devnet.json", import.meta.url), "utf8"),
);

export const bytes = (account: RawAccount) => new Uint8Array(Buffer.from(account.data, "base64"));
export const key = (account: RawAccount) => new PublicKey(account.address);
