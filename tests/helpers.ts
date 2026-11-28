import * as anchor from "@anchor-lang/core";
import { assert } from "chai";
import { confirmOverHttp } from "../packages/core/dist/index.js";

const { Keypair, LAMPORTS_PER_SOL } = anchor.web3;
type Connection = anchor.web3.Connection;

/**
 * A provider that sends and reads at the same commitment; otherwise reads can see state from
 * before a transaction. Also sets it as the global provider.
 */
export function confirmedProvider(): anchor.AnchorProvider {
  const env = anchor.AnchorProvider.env();
  const connection = new anchor.web3.Connection(env.connection.rpcEndpoint, "confirmed");
  // Confirming through the WebSocket intermittently loses notifications from the test validator.
  confirmOverHttp(connection as never);
  const provider = new anchor.AnchorProvider(
    connection,
    env.wallet,
    { commitment: "confirmed", preflightCommitment: "confirmed" },
  );
  anchor.setProvider(provider);
  return provider;
}

export async function fundedKeypair(connection: Connection, sol = 5): Promise<anchor.web3.Keypair> {
  const keypair = Keypair.generate();
  const signature = await connection.requestAirdrop(keypair.publicKey, sol * LAMPORTS_PER_SOL);
  await connection.confirmTransaction(
    { signature, ...(await connection.getLatestBlockhash()) },
    "confirmed",
  );
  return keypair;
}

export async function waitForSlot(connection: Connection, target: number): Promise<void> {
  while ((await connection.getSlot("confirmed")) < target) {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** Asserts that a transaction fails and that its error or logs mention `expected`. */
export async function expectFailure(promise: Promise<unknown>, expected: string): Promise<void> {
  try {
    await promise;
  } catch (error) {
    const logs = (error as { logs?: string[] }).logs ?? [];
    const text = [String(error), ...logs].join("\n");
    assert.include(text, expected);
    return;
  }
  assert.fail(`expected the transaction to fail with "${expected}"`);
}
