// Reimplements `solana-verify get-program-hash` (0.5.2, src/main.rs `get_program_hash`):
// take the program bytes, strip all trailing zero bytes, SHA-256. See docs/spike.md.
import type { Commitment, Connection } from "@solana/web3.js";
import { PublicKey } from "@solana/web3.js";
import { BPF_LOADER_LEGACY, BPF_LOADER_UPGRADEABLE, PROGRAM_DATA_HEADER_LEN } from "./constants.js";
import { sha256, toHex } from "./sha256.js";

// UpgradeableLoaderState variant tags (bincode u32).
const STATE_PROGRAM = 2;
const STATE_PROGRAM_DATA = 3;

export async function hashProgramBytes(bytes: Uint8Array): Promise<string> {
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  return toHex(await sha256(bytes.subarray(0, end)));
}

const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);

/** Reads the ProgramData address from an upgradeable program account. */
export function parseProgramAccount(data: Uint8Array): PublicKey {
  if (data.length < 36 || view(data).getUint32(0, true) !== STATE_PROGRAM) {
    throw new Error("Not an upgradeable program account");
  }
  return new PublicKey(data.slice(4, 36));
}

export interface ProgramDataState {
  deploySlot: number;
  upgradeAuthority: string | null;
  programBytes: Uint8Array;
}

export function parseProgramData(data: Uint8Array): ProgramDataState {
  if (data.length < PROGRAM_DATA_HEADER_LEN || view(data).getUint32(0, true) !== STATE_PROGRAM_DATA) {
    throw new Error("Not a ProgramData account");
  }
  return {
    deploySlot: Number(view(data).getBigUint64(4, true)),
    upgradeAuthority: data[12] === 1 ? new PublicKey(data.slice(13, 45)).toBase58() : null,
    programBytes: data.subarray(PROGRAM_DATA_HEADER_LEN),
  };
}

export interface ProgramHash {
  hash: string;
  /** `null` for legacy loaders, which have no ProgramData account. */
  programData: string | null;
  deploySlot: number | null;
  upgradeAuthority: string | null;
}

/**
 * The slot, upgrade authority and hash always come from one ProgramData response, so a hash is
 * never paired with the slot of another deployment.
 */
export async function computeProgramHash(
  connection: Connection,
  programId: PublicKey,
  commitment: Commitment = "finalized",
): Promise<ProgramHash> {
  const program = await connection.getAccountInfo(programId, commitment);
  if (!program) throw new Error(`Program ${programId.toBase58()} is not deployed`);

  if (BPF_LOADER_LEGACY.some((loader) => loader.equals(program.owner))) {
    return {
      hash: await hashProgramBytes(program.data),
      programData: null,
      deploySlot: null,
      upgradeAuthority: null,
    };
  }
  if (!program.owner.equals(BPF_LOADER_UPGRADEABLE)) {
    throw new Error(`Unsupported program loader: ${program.owner.toBase58()}`);
  }

  const address = parseProgramAccount(program.data);
  const account = await connection.getAccountInfo(address, commitment);
  if (!account || !account.owner.equals(BPF_LOADER_UPGRADEABLE)) {
    throw new Error(`Program ${programId.toBase58()} has been closed`);
  }
  const state = parseProgramData(account.data);
  return {
    hash: await hashProgramBytes(state.programBytes),
    programData: address.toBase58(),
    deploySlot: state.deploySlot,
    upgradeAuthority: state.upgradeAuthority,
  };
}
