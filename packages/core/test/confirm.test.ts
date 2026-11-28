import type { Connection } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { confirmOverHttp } from "../src/index.js";

type Status = { confirmationStatus?: string; err: unknown } | null;

/** Serves one status per poll, repeating the last one. */
function connectionWith(statuses: Status[]) {
  let polls = 0;
  const connection = {
    commitment: "confirmed",
    getSignatureStatuses: async () => {
      const status = statuses[Math.min(polls++, statuses.length - 1)];
      return { context: { slot: 1 }, value: [status] };
    },
  } as unknown as Connection;
  confirmOverHttp(connection, { timeoutMs: 100, intervalMs: 1 });
  return { connection, polls: () => polls };
}

describe("confirmOverHttp", () => {
  it("waits until the wanted commitment is reached", async () => {
    const { connection, polls } = connectionWith([
      null,
      { confirmationStatus: "processed", err: null },
      { confirmationStatus: "confirmed", err: null },
    ]);
    expect((await connection.confirmTransaction("sig")).value.err).toBeNull();
    expect(polls()).toBe(3);
  });

  it("does not accept confirmed when finalized was asked for", async () => {
    const { connection } = connectionWith([{ confirmationStatus: "confirmed", err: null }]);
    await expect(connection.confirmTransaction("sig", "finalized")).rejects.toThrow("sig");
  });

  it("accepts a higher level than asked for, and a blockhash strategy", async () => {
    const { connection } = connectionWith([{ confirmationStatus: "finalized", err: null }]);
    const result = await connection.confirmTransaction(
      { signature: "sig", blockhash: "b", lastValidBlockHeight: 1 },
      "processed",
    );
    expect(result.value.err).toBeNull();
  });

  it("reports an on-chain failure as value.err", async () => {
    const err = { InstructionError: [0, { Custom: 6000 }] };
    const { connection } = connectionWith([{ confirmationStatus: "confirmed", err }]);
    expect((await connection.confirmTransaction("sig")).value.err).toEqual(err);
  });

  it("times out naming the signature when the transaction never appears", async () => {
    const { connection } = connectionWith([null]);
    await expect(connection.confirmTransaction("sigXYZ")).rejects.toThrow("Check signature sigXYZ");
  });
});
