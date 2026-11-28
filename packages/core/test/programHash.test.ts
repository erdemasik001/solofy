import { Connection, PublicKey, type AccountInfo } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { computeProgramHash, hashProgramBytes, parseProgramData } from "../src/index.js";
import { bytes, deployments, fixture, type RawAccount } from "./fixtures.js";

interface ProgramFixture {
  deploySlot: number;
  oracle: { command: string; output: string };
  program: RawAccount;
  programData: RawAccount;
}

/** A connection that serves the captured accounts and records what was asked. */
function fixtureConnection(accounts: RawAccount[]) {
  const asked: string[] = [];
  const connection = {
    getAccountInfo: async (address: PublicKey): Promise<AccountInfo<Buffer> | null> => {
      asked.push(address.toBase58());
      const found = accounts.find((a) => a.address === address.toBase58());
      if (!found) return null;
      return {
        data: Buffer.from(found.data, "base64"),
        owner: new PublicKey(found.owner),
        lamports: found.lamports,
        executable: false,
      };
    },
  } as unknown as Connection;
  return { connection, asked };
}

describe("program hash: equals `solana-verify get-program-hash` on real devnet bytes", () => {
  for (const name of ["honest", "tampered", "upgrade"]) {
    it(`${name} target`, async () => {
      const data = fixture<ProgramFixture>(`program-${name}`);
      const { connection, asked } = fixtureConnection([data.program, data.programData]);
      const result = await computeProgramHash(connection, new PublicKey(data.program.address));

      expect(result.hash).toBe(data.oracle.output);
      expect(result.hash).toBe(deployments.targets[name].programHash);
      expect(result.deploySlot).toBe(data.deploySlot);
      expect(result.programData).toBe(data.programData.address);
      expect(result.upgradeAuthority).toBe(deployments.targets[name].upgradeAuthority);
      expect(asked).toEqual([data.program.address, data.programData.address]);
    });
  }

  it("the tampered binary hashes differently from the honest one", () => {
    expect(fixture<ProgramFixture>("program-tampered").oracle.output).not.toBe(
      fixture<ProgramFixture>("program-honest").oracle.output,
    );
  });
});

describe("hashProgramBytes", () => {
  it("ignores trailing zeros only", async () => {
    const base = await hashProgramBytes(new Uint8Array([1, 0, 2]));
    expect(await hashProgramBytes(new Uint8Array([1, 0, 2, 0, 0, 0]))).toBe(base);
    expect(await hashProgramBytes(new Uint8Array([0, 1, 0, 2]))).not.toBe(base);
    expect(await hashProgramBytes(new Uint8Array([1, 2]))).not.toBe(base);
  });

  it("hashes all-zero input as empty input", async () => {
    expect(await hashProgramBytes(new Uint8Array(8))).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });
});

describe("loader errors", () => {
  const honest = fixture<ProgramFixture>("program-honest");
  const id = new PublicKey(honest.program.address);

  it("reports a program that is not deployed", async () => {
    await expect(computeProgramHash(fixtureConnection([]).connection, id)).rejects.toThrow(
      "not deployed",
    );
  });

  it("reports a closed program", async () => {
    await expect(
      computeProgramHash(fixtureConnection([honest.program]).connection, id),
    ).rejects.toThrow("closed");
  });

  it("rejects another loader", async () => {
    const foreign = { ...honest.program, owner: "11111111111111111111111111111111" };
    await expect(computeProgramHash(fixtureConnection([foreign]).connection, id)).rejects.toThrow(
      "Unsupported program loader",
    );
  });

  it("rejects a program account passed as ProgramData", () => {
    expect(() => parseProgramData(bytes(honest.program))).toThrow("Not a ProgramData");
  });
});
