import * as anchor from "@anchor-lang/core";
import { assert } from "chai";

describe("workspace skeleton", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  for (const name of ["solofy_registry", "solofy_demo_vault"] as const) {
    it(`deploys ${name} to the local validator`, async () => {
      const programId = anchor.workspace[name].programId;
      const account = await provider.connection.getAccountInfo(programId);
      assert.isNotNull(account, `${name} account not found`);
      assert.isTrue(account?.executable, `${name} is not executable`);
    });
  }
});
