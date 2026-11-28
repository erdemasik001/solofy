import * as anchor from "@anchor-lang/core";
import { Program } from "@anchor-lang/core";
import { assert } from "chai";
import type { SolofyRegistry } from "../target/types/solofy_registry";

const { Keypair, PublicKey, LAMPORTS_PER_SOL } = anchor.web3;
const { BN } = anchor;
type Keypair = anchor.web3.Keypair;

const BPF_LOADER_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const MIN_STAKE = LAMPORTS_PER_SOL / 2;
// Same program as on devnet; only the periods are short so the tests can wait them out.
const UNBONDING_SLOTS = 20;
const PARAMS = {
  minStake: new BN(MIN_STAKE),
  quorum: 2,
  attestWindowSlots: new BN(5),
  unbondingSlots: new BN(UNBONDING_SLOTS),
  slashBps: 5000,
  heartbeatTtlSlots: new BN(750),
};

describe("solofy_registry: config and verifier lifecycle", () => {
  // Send and read at the same commitment; otherwise reads can see state from before a transaction.
  const env = anchor.AnchorProvider.env();
  const provider = new anchor.AnchorProvider(
    new anchor.web3.Connection(env.connection.rpcEndpoint, "confirmed"),
    env.wallet,
    { commitment: "confirmed", preflightCommitment: "confirmed" },
  );
  anchor.setProvider(provider);
  const program = anchor.workspace.solofy_registry as Program<SolofyRegistry>;
  const connection = provider.connection;
  const admin = provider.wallet.publicKey;

  const pda = (seeds: Buffer[], programId = program.programId) =>
    PublicKey.findProgramAddressSync(seeds, programId)[0];
  const config = pda([Buffer.from("config")]);
  const programData = pda([program.programId.toBuffer()], BPF_LOADER_UPGRADEABLE);
  const verifierPda = (authority: anchor.web3.PublicKey) =>
    pda([Buffer.from("verifier"), authority.toBuffer()]);

  const name = (text: string) => {
    const bytes = Buffer.alloc(32);
    bytes.write(text);
    return [...bytes];
  };

  async function fundedKeypair(sol = 5): Promise<Keypair> {
    const keypair = Keypair.generate();
    const signature = await connection.requestAirdrop(keypair.publicKey, sol * LAMPORTS_PER_SOL);
    await connection.confirmTransaction(
      { signature, ...(await connection.getLatestBlockhash()) },
      "confirmed",
    );
    return keypair;
  }

  async function waitForSlot(target: number): Promise<void> {
    while ((await connection.getSlot("confirmed")) < target) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  /** Asserts that a transaction fails and that its error or logs mention `expected`. */
  async function expectFailure(promise: Promise<unknown>, expected: string): Promise<void> {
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

  const initialize = (params: typeof PARAMS, signer?: Keypair) => {
    const builder = program.methods.initializeConfig(params).accountsPartial({
      admin: signer?.publicKey ?? admin,
      config,
      program: program.programId,
      programData,
    });
    return (signer ? builder.signers([signer]) : builder).rpc();
  };

  const register = (verifier: Keypair, stake = MIN_STAKE) =>
    program.methods
      .registerVerifier(name("verifier"), new BN(stake))
      .accountsPartial({
        authority: verifier.publicKey,
        config,
        verifier: verifierPda(verifier.publicKey),
      })
      .signers([verifier])
      .rpc();

  const addStake = (verifier: Keypair, amount: number) =>
    program.methods
      .addStake(new BN(amount))
      .accountsPartial({
        authority: verifier.publicKey,
        verifier: verifierPda(verifier.publicKey),
      })
      .signers([verifier])
      .rpc();

  type SelfAction = "heartbeat" | "requestUnstake" | "withdrawStake";
  const act = (action: SelfAction, signer: Keypair, target = verifierPda(signer.publicKey)) =>
    program.methods[action]()
      .accountsPartial({ authority: signer.publicKey, config, verifier: target })
      .signers([signer])
      .rpc();

  const fetchVerifier = (authority: anchor.web3.PublicKey) =>
    program.account.verifier.fetch(verifierPda(authority));
  const lamports = (key: anchor.web3.PublicKey) => connection.getBalance(key, "confirmed");
  const rentExemptFor = async (key: anchor.web3.PublicKey) => {
    const account = await connection.getAccountInfo(key, "confirmed");
    assert.isNotNull(account);
    return connection.getMinimumBalanceForRentExemption(account!.data.length);
  };

  describe("config", () => {
    it("rejects initialize_config from a key that is not the upgrade authority", async () => {
      const intruder = await fundedKeypair();
      await expectFailure(initialize(PARAMS, intruder), "NotUpgradeAuthority");
      assert.isNull(await connection.getAccountInfo(config));
    });

    it("rejects invalid parameters at initialization", async () => {
      await expectFailure(
        initialize({ ...PARAMS, unbondingSlots: new BN(9) }),
        "UnbondingTooShort",
      );
      assert.isNull(await connection.getAccountInfo(config));
    });

    it("initializes the config with the upgrade authority as admin", async () => {
      await initialize(PARAMS);
      const account = await program.account.config.fetch(config);
      assert.isTrue(account.admin.equals(admin));
      assert.equal(account.minStake.toNumber(), MIN_STAKE);
      assert.equal(account.quorum, 2);
      assert.equal(account.attestWindowSlots.toNumber(), 5);
      assert.equal(account.unbondingSlots.toNumber(), UNBONDING_SLOTS);
      assert.equal(account.slashBps, 5000);
      assert.equal(account.heartbeatTtlSlots.toNumber(), 750);
    });

    it("cannot be initialized twice", async () => {
      await expectFailure(initialize(PARAMS), "already in use");
    });

    const update = (params: typeof PARAMS, signer?: Keypair) => {
      const builder = program.methods
        .updateConfig(params)
        .accountsPartial({ admin: signer?.publicKey ?? admin, config });
      return (signer ? builder.signers([signer]) : builder).rpc();
    };

    it("lets the admin update the config", async () => {
      await update({ ...PARAMS, quorum: 3 });
      assert.equal((await program.account.config.fetch(config)).quorum, 3);
      await update(PARAMS);
      assert.equal((await program.account.config.fetch(config)).quorum, 2);
    });

    it("rejects update_config from a non-admin", async () => {
      const intruder = await fundedKeypair();
      await expectFailure(update({ ...PARAMS, quorum: 1 }, intruder), "Unauthorized");
      assert.equal((await program.account.config.fetch(config)).quorum, 2);
    });

    it("rejects invalid parameters on update", async () => {
      const cases: [Partial<typeof PARAMS>, string][] = [
        [{ minStake: new BN(0) }, "InvalidMinStake"],
        [{ quorum: 0 }, "InvalidQuorum"],
        [{ heartbeatTtlSlots: new BN(0) }, "InvalidSlotPeriod"],
        [{ slashBps: 10_001 }, "InvalidSlashBps"],
        [{ attestWindowSlots: new BN(11) }, "UnbondingTooShort"],
      ];
      for (const [change, expected] of cases) {
        await expectFailure(update({ ...PARAMS, ...change }), expected);
      }
    });
  });

  describe("verifier lifecycle", () => {
    it("register → heartbeat → unstake → wait → withdraw returns exactly the stake", async () => {
      const verifier = await fundedKeypair();
      const account = verifierPda(verifier.publicKey);
      const extra = LAMPORTS_PER_SOL / 4;

      await register(verifier);
      const rentExempt = await rentExemptFor(account);
      assert.equal(await lamports(account), rentExempt + MIN_STAKE);
      let state = await fetchVerifier(verifier.publicKey);
      assert.isTrue(state.authority.equals(verifier.publicKey));
      assert.deepEqual(state.name, name("verifier"));
      assert.equal(state.stake.toNumber(), MIN_STAKE);
      assert.deepEqual(state.status, { active: {} });
      assert.isAbove(state.registeredSlot.toNumber(), 0);
      assert.equal(state.lastHeartbeatSlot.toNumber(), 0);

      await addStake(verifier, extra);
      assert.equal(await lamports(account), rentExempt + MIN_STAKE + extra);
      assert.equal((await fetchVerifier(verifier.publicKey)).stake.toNumber(), MIN_STAKE + extra);

      await act("heartbeat", verifier);
      state = await fetchVerifier(verifier.publicKey);
      assert.isAtLeast(state.lastHeartbeatSlot.toNumber(), state.registeredSlot.toNumber());

      await act("requestUnstake", verifier);
      state = await fetchVerifier(verifier.publicKey);
      assert.deepEqual(state.status, { unbonding: {} });
      const requested = state.unbondRequestedSlot.toNumber();
      assert.isAbove(requested, 0);

      await waitForSlot(requested + UNBONDING_SLOTS);
      // The provider wallet pays the fee, so the authority's balance moves by the stake only.
      const before = await lamports(verifier.publicKey);
      await act("withdrawStake", verifier);

      assert.equal(await lamports(verifier.publicKey), before + MIN_STAKE + extra);
      assert.equal(await lamports(account), rentExempt, "only the rent-exempt minimum remains");
      state = await fetchVerifier(verifier.publicKey);
      assert.deepEqual(state.status, { exited: {} });
      assert.equal(state.stake.toNumber(), 0);
    });

    it("rejects registration below min_stake", async () => {
      const verifier = await fundedKeypair();
      await expectFailure(register(verifier, MIN_STAKE - 1), "StakeBelowMinimum");
      assert.isNull(await connection.getAccountInfo(verifierPda(verifier.publicKey)));
    });

    it("rejects a second registration", async () => {
      const verifier = await fundedKeypair();
      await register(verifier);
      await expectFailure(register(verifier, MIN_STAKE + 1), "already in use");
      assert.equal((await fetchVerifier(verifier.publicKey)).stake.toNumber(), MIN_STAKE);
    });

    it("rejects add_stake of zero", async () => {
      const verifier = await fundedKeypair();
      await register(verifier);
      await expectFailure(addStake(verifier, 0), "ZeroAmount");
    });

    it("rejects acting on another verifier's account", async () => {
      const owner = await fundedKeypair();
      const intruder = await fundedKeypair();
      await register(owner);
      await register(intruder);
      for (const action of ["heartbeat", "requestUnstake", "withdrawStake"] as const) {
        await expectFailure(act(action, intruder, verifierPda(owner.publicKey)), "ConstraintSeeds");
      }
      assert.deepEqual((await fetchVerifier(owner.publicKey)).status, { active: {} });
    });

    it("rejects withdraw while still active", async () => {
      const verifier = await fundedKeypair();
      await register(verifier);
      await expectFailure(act("withdrawStake", verifier), "VerifierNotUnbonding");
    });

    it("keeps the stake locked until unbonding ends and limits unbonding actions", async () => {
      const verifier = await fundedKeypair();
      const account = verifierPda(verifier.publicKey);
      await register(verifier);
      await act("requestUnstake", verifier);
      const locked = await lamports(account);

      await expectFailure(act("withdrawStake", verifier), "UnbondingNotFinished");
      await expectFailure(act("requestUnstake", verifier), "VerifierNotActive");
      await expectFailure(act("heartbeat", verifier), "VerifierNotActive");
      await expectFailure(addStake(verifier, 1000), "VerifierNotActive");

      assert.equal(await lamports(account), locked);
      assert.equal((await fetchVerifier(verifier.publicKey)).stake.toNumber(), MIN_STAKE);
    });

    it("rejects every action after exit, including re-registration", async () => {
      const verifier = await fundedKeypair();
      const account = verifierPda(verifier.publicKey);
      await register(verifier);
      await act("requestUnstake", verifier);
      const requested = (await fetchVerifier(verifier.publicKey)).unbondRequestedSlot.toNumber();
      await waitForSlot(requested + UNBONDING_SLOTS);
      await act("withdrawStake", verifier);
      const afterExit = await lamports(account);

      await expectFailure(act("heartbeat", verifier), "VerifierNotActive");
      await expectFailure(addStake(verifier, 1000), "VerifierNotActive");
      await expectFailure(act("requestUnstake", verifier), "VerifierNotActive");
      await expectFailure(act("withdrawStake", verifier), "VerifierNotUnbonding");
      await expectFailure(register(verifier), "already in use");

      assert.equal(await lamports(account), afterExit);
      assert.equal(afterExit, await rentExemptFor(account));
    });
  });
});
