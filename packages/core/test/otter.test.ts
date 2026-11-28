import { createHash } from "node:crypto";
import { Connection, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { argValue, decodeOtterBuildParams, readOtterBuildParams } from "../src/index.js";
import { OTTER_VERIFY_IDL } from "../src/idl/otter_verify.js";
import { bytes, fixture, key, type RawAccount } from "./fixtures.js";

const { account } = fixture<{ account: RawAccount }>("otter-build-params");

describe("otter-verify BuildParams", () => {
  it("has Anchor's discriminator for the account name, as a real account does", () => {
    const expected = [...createHash("sha256").update("account:BuildParams").digest().subarray(0, 8)];
    expect([...OTTER_VERIFY_IDL.accounts[0].discriminator]).toEqual(expected);
    expect([...bytes(account).subarray(0, 8)]).toEqual(expected);
  });

  it("decodes a real devnet PDA", () => {
    const params = decodeOtterBuildParams(key(account), bytes(account));
    expect(params).toMatchObject({
      version: "0.4.2",
      gitUrl: "https://github.com/smartcontractkit/chainlink-ccip",
      commit: "f93a56f0edc533b3a50c07f55182753b4c4b5b69",
      libraryName: "fee_quoter",
      mountPath: "chains/solana/contracts",
      baseImage: null,
      claimedDeploySlot: "369706340",
    });
  });

  it("derives the PDA from the signer and program it names", () => {
    const params = decodeOtterBuildParams(key(account), bytes(account));
    const [derived] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("otter_verify"),
        new PublicKey(params.signer).toBytes(),
        new PublicKey(params.program).toBytes(),
      ],
      new PublicKey(account.owner),
    );
    expect(derived.toBase58()).toBe(account.address);
  });

  it("reads flags in both forms and returns null when absent or dangling", () => {
    expect(argValue(["--library-name", "x"], "--library-name")).toBe("x");
    expect(argValue(["--base-image=img"], "--base-image", "-b")).toBe("img");
    expect(argValue(["-b", "img"], "--base-image", "-b")).toBe("img");
    expect(argValue(["--library-name"], "--library-name")).toBeNull();
    expect(argValue([], "--mount-path")).toBeNull();
  });

  it("is unsupported where otter-verify is not deployed", async () => {
    const empty = { getAccountInfo: async () => null } as unknown as Connection;
    expect(await readOtterBuildParams(empty, PublicKey.default)).toEqual({ status: "unsupported" });
  });
});
