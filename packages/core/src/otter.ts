// Reads build parameters that anyone may have published for a program in otter-verify PDAs.
// There is one PDA per (signer, program) and nothing vouches for a signer: treat the result as a
// suggestion to prefill a claim, never as truth. `deploy_slot` is copied from instruction
// arguments without being checked, hence the name `claimedDeploySlot`.
import { BorshAccountsCoder, type Idl } from "@anchor-lang/core";
import { Buffer } from "buffer";
import { Connection, PublicKey } from "@solana/web3.js";
import { OTTER_VERIFY_IDL } from "./idl/otter_verify.js";

export const OTTER_VERIFY_PROGRAM_ID = new PublicKey(OTTER_VERIFY_IDL.address);

const coder = new BorshAccountsCoder(OTTER_VERIFY_IDL as unknown as Idl);

export interface OtterBuildParams {
  pda: string;
  program: string;
  signer: string;
  version: string;
  gitUrl: string;
  commit: string;
  args: string[];
  libraryName: string | null;
  mountPath: string | null;
  baseImage: string | null;
  claimedDeploySlot: string;
}

/** The value of a `--flag value` or `--flag=value` pair. */
export function argValue(args: readonly string[], ...flags: string[]): string | null {
  for (const [i, arg] of args.entries()) {
    for (const flag of flags) {
      if (arg === flag) return args[i + 1] ?? null;
      if (arg.startsWith(`${flag}=`)) return arg.slice(flag.length + 1);
    }
  }
  return null;
}

export function decodeOtterBuildParams(pda: PublicKey, data: Uint8Array): OtterBuildParams {
  const raw = coder.decode("BuildParams", Buffer.from(data));
  const args: string[] = raw.args;
  return {
    pda: pda.toBase58(),
    program: raw.address.toBase58(),
    signer: raw.signer.toBase58(),
    version: raw.version,
    gitUrl: raw.git_url,
    commit: raw.commit,
    args,
    libraryName: argValue(args, "--library-name"),
    mountPath: argValue(args, "--mount-path"),
    baseImage: argValue(args, "--base-image", "-b"),
    claimedDeploySlot: raw.deploy_slot.toString(),
  };
}

export type OtterResult =
  | { status: "ok"; entries: OtterBuildParams[] }
  /** The otter-verify program does not exist on this cluster. */
  | { status: "unsupported" };

export async function readOtterBuildParams(
  connection: Connection,
  program: PublicKey,
): Promise<OtterResult> {
  const deployed = await connection.getAccountInfo(OTTER_VERIFY_PROGRAM_ID);
  if (!deployed?.executable) return { status: "unsupported" };

  const { offset, bytes } = coder.memcmp("BuildParams");
  const accounts = await connection.getProgramAccounts(OTTER_VERIFY_PROGRAM_ID, {
    filters: [
      { memcmp: { offset: offset ?? 0, bytes: bytes! } },
      // `address`, the program being described, is the first field.
      { memcmp: { offset: 8, bytes: program.toBase58() } },
    ],
  });
  return {
    status: "ok",
    entries: accounts.map((a) => decodeOtterBuildParams(a.pubkey, a.account.data)),
  };
}
