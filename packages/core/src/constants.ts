import { PublicKey } from "@solana/web3.js";

export const BPF_LOADER_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
export const BPF_LOADER_LEGACY = [
  new PublicKey("BPFLoader1111111111111111111111111111111111"),
  new PublicKey("BPFLoader2111111111111111111111111111111111"),
];

export const DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

/** Size of the ProgramData metadata that precedes the program bytes. */
export const PROGRAM_DATA_HEADER_LEN = 45;
