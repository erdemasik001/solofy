// web3.js confirms transactions by waiting for a WebSocket notification, and reports a timeout
// when it is lost even though the transaction succeeded. This asks over HTTP instead.
import type { Commitment, Connection } from "@solana/web3.js";

export interface ConfirmOptions {
  timeoutMs?: number;
  intervalMs?: number;
}

const RANK = { processed: 0, confirmed: 1, finalized: 2 } as const;

/** Which of the three levels a requested commitment means (older names included). */
function rank(commitment: Commitment | undefined): number {
  if (commitment === "processed" || commitment === "recent") return RANK.processed;
  if (commitment === "confirmed" || commitment === "single" || commitment === "singleGossip") {
    return RANK.confirmed;
  }
  return RANK.finalized;
}

/**
 * Makes `connection.confirmTransaction` poll `getSignatureStatuses`. Returns the same connection.
 * Like the original, a transaction that failed on-chain resolves with `value.err` set.
 */
export function confirmOverHttp(connection: Connection, options: ConfirmOptions = {}): Connection {
  const { timeoutMs = 60_000, intervalMs = 500 } = options;
  const confirm = async (strategy: string | { signature: string }, commitment?: Commitment) => {
    const signature = typeof strategy === "string" ? strategy : strategy.signature;
    const wanted = rank(commitment ?? connection.commitment);
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const { context, value } = await connection.getSignatureStatuses([signature]);
      const status = value[0];
      if (status?.err) return { context, value: { err: status.err } };
      const reached = status?.confirmationStatus;
      if (reached && RANK[reached] >= wanted) return { context, value: { err: null } };
      if (Date.now() >= deadline) {
        throw new Error(
          `Transaction was not confirmed in ${timeoutMs / 1000} seconds. ` +
            `It is unknown if it succeeded or failed. Check signature ${signature}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  };
  connection.confirmTransaction = confirm as Connection["confirmTransaction"];
  return connection;
}
