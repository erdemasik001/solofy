import { PublicKey } from "@solana/web3.js";
import { BPF_LOADER_UPGRADEABLE } from "./constants.js";
import { sha256 } from "./sha256.js";

const encoder = new TextEncoder();

function derive(seeds: Uint8Array[], programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, programId)[0];
}

function u64le(value: number | bigint): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(value), true);
  return bytes;
}

export const configPda = (registry: PublicKey): PublicKey =>
  derive([encoder.encode("config")], registry);

export const verifierPda = (registry: PublicKey, authority: PublicKey): PublicKey =>
  derive([encoder.encode("verifier"), authority.toBytes()], registry);

export const claimPda = (
  registry: PublicKey,
  target: PublicKey,
  deploySlot: number | bigint,
  sourceHash: Uint8Array,
): PublicKey =>
  derive([encoder.encode("claim"), target.toBytes(), u64le(deploySlot), sourceHash], registry);

export const attestationPda = (
  registry: PublicKey,
  claim: PublicKey,
  authority: PublicKey,
): PublicKey =>
  derive([encoder.encode("attestation"), claim.toBytes(), authority.toBytes()], registry);

export const programDataAddress = (program: PublicKey): PublicKey =>
  derive([program.toBytes()], BPF_LOADER_UPGRADEABLE);

export interface Source {
  repoUrl: string;
  commit: string;
  libraryName: string;
  mountPath: string;
  baseImage: string | null;
}

/** The same canonical hash the registry computes on-chain. */
export function sourceHash(source: Source): Promise<Uint8Array> {
  const fields = [
    source.repoUrl,
    source.commit,
    source.libraryName,
    source.mountPath,
    source.baseImage ?? "",
  ];
  return sha256(encoder.encode(fields.join("\0")));
}
