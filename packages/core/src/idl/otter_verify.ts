// Minimal IDL for the `BuildParams` account of otter-verify, written from its source
// (otter-sec/otter-verify @ 3d66225, programs/otter-verify/src/lib.rs:128-138) because no IDL
// could be fetched on-chain. The discriminator is Anchor's convention,
// sha256("account:BuildParams")[0..8]; a test recomputes it and checks a real devnet account.
export const OTTER_VERIFY_IDL = {
  address: "verifycLy8mB96wd9wqq3WDXQwM4oU6r42Th37Db9fC",
  metadata: { name: "otter_verify", version: "0.1.0", spec: "0.1.0" },
  instructions: [],
  accounts: [{ name: "BuildParams", discriminator: [206, 101, 194, 136, 135, 113, 115, 12] }],
  types: [
    {
      name: "BuildParams",
      type: {
        kind: "struct",
        fields: [
          { name: "address", type: "pubkey" },
          { name: "signer", type: "pubkey" },
          { name: "version", type: "string" },
          { name: "git_url", type: "string" },
          { name: "commit", type: "string" },
          { name: "args", type: { vec: "string" } },
          { name: "deploy_slot", type: "u64" },
          { name: "bump", type: "u8" },
        ],
      },
    },
  ],
} as const;
