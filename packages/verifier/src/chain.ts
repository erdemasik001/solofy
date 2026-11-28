// Everything the node needs from the cluster, behind an interface so the node can be tested.
import { AnchorProvider, Program } from "@anchor-lang/core";
import {
  DEVNET_GENESIS_HASH,
  Registry,
  attestationPda,
  computeProgramHash,
  configPda,
  confirmOverHttp,
  idlFor,
  normalizeVerifier,
  verifierPda,
  type Claim,
  type ProgramHash,
  type SolofyRegistry,
  type Verdict,
  type Verifier,
} from "@solofy/core";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";

export interface ChainClient {
  listClaims(): Promise<Claim[]>;
  /** `null` if there is no such account. */
  fetchClaim(address: string): Promise<Claim | null>;
  currentSlot(): Promise<number>;
  hasAttested(claim: string): Promise<boolean>;
  /** Slot and hash of the target's current deployment, from one account read. */
  programHash(target: string): Promise<ProgramHash>;
  minStake(): Promise<number>;
  /** This node's verifier account, or `null` if it is not registered. */
  self(): Promise<Verifier | null>;
  attest(claim: Claim, verdict: Verdict, rebuiltHash: string, onchainHash: string): Promise<string>;
  heartbeat(): Promise<string>;
  /** Calls back when a claim account changes. Returns the unsubscribe function. */
  watchClaims(onChange: (address: string) => void): () => Promise<void>;
}

const MAINNET_GENESIS_HASH = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

/** Devnet or a validator on this machine. Mainnet is refused wherever the URL points. */
export async function assertAllowedCluster(connection: Connection): Promise<void> {
  const genesis = await connection.getGenesisHash();
  const host = new URL(connection.rpcEndpoint).hostname;
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(host);
  if (genesis === MAINNET_GENESIS_HASH || (genesis !== DEVNET_GENESIS_HASH && !local)) {
    throw new Error(`Refusing to run against this cluster (genesis ${genesis}): devnet only`);
  }
}

function walletFor(keypair: Keypair) {
  const sign = <T>(transaction: T): T => {
    (transaction as Transaction).partialSign(keypair);
    return transaction;
  };
  return {
    publicKey: keypair.publicKey,
    signTransaction: async <T>(transaction: T) => sign(transaction),
    signAllTransactions: async <T>(transactions: T[]) => transactions.map(sign),
  };
}

const hashBytes = (hex: string): number[] => {
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error(`Not a 32-byte hex hash: ${hex}`);
  return [...Buffer.from(hex, "hex")];
};

export function rpcChainClient(
  connection: Connection,
  programId: PublicKey,
  keypair: Keypair,
): ChainClient {
  confirmOverHttp(connection);
  const registry = new Registry(connection, programId);
  const provider = new AnchorProvider(connection, walletFor(keypair), {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  const program = new Program<SolofyRegistry>(idlFor(programId), provider);
  const config = configPda(programId);
  const authority = keypair.publicKey;
  const verifier = verifierPda(programId, authority);

  return {
    listClaims: () => registry.fetchClaims(),
    async fetchClaim(address) {
      const key = new PublicKey(address);
      if ((await connection.getAccountInfo(key, "confirmed")) === null) return null;
      return registry.fetchClaim(key);
    },
    currentSlot: () => connection.getSlot("confirmed"),
    async hasAttested(claim) {
      const pda = attestationPda(programId, new PublicKey(claim), authority);
      return (await connection.getAccountInfo(pda, "confirmed")) !== null;
    },
    programHash: (target) => computeProgramHash(connection, new PublicKey(target), "confirmed"),
    async minStake() {
      return (await registry.fetchConfig()).minStake;
    },
    async self() {
      const raw = await program.account.verifier.fetchNullable(verifier);
      return raw ? normalizeVerifier(verifier, raw) : null;
    },
    attest(claim, verdict, rebuiltHash, onchainHash) {
      const claimKey = new PublicKey(claim.address);
      type VerdictArg = Parameters<Program<SolofyRegistry>["methods"]["attest"]>[0];
      return program.methods
        .attest({ [verdict]: {} } as unknown as VerdictArg, hashBytes(rebuiltHash), hashBytes(onchainHash))
        .accountsPartial({
          authority,
          config,
          verifier,
          claim: claimKey,
          attestation: attestationPda(programId, claimKey, authority),
          targetProgram: new PublicKey(claim.targetProgram),
          programData: new PublicKey(claim.programData),
          systemProgram: SystemProgram.programId,
        })
        .rpc();
    },
    heartbeat: () =>
      program.methods.heartbeat().accountsPartial({ authority, config, verifier }).rpc(),
    watchClaims(onChange) {
      const filter = registry.program.coder.accounts.memcmp("claim");
      const id = connection.onProgramAccountChange(
        programId,
        ({ accountId }) => onChange(accountId.toBase58()),
        {
          commitment: "confirmed",
          filters: [{ memcmp: { offset: filter.offset ?? 0, bytes: filter.bytes } }],
        },
      );
      return () => connection.removeProgramAccountChangeListener(id);
    },
  };
}

