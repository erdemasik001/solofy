// Watches claims, rebuilds their sources one at a time and attests the result.
import { createHash } from "node:crypto";
import type { Claim, ProgramHash, Verdict } from "@solofy/core";
import type { BuildEngine } from "./build.js";
import type { ChainClient } from "./chain.js";
import type { Logger } from "./log.js";
import { checkPolicy, type PolicyConfig } from "./policy.js";

export interface NodeOptions {
  chain: ChainClient;
  engine: BuildEngine;
  log: Logger;
  policy: PolicyConfig;
  /** Demo only: vote `match` on everything without building. */
  evil: boolean;
  pollIntervalMs: number;
  heartbeatIntervalMs: number;
  /** Attempts per claim when no verdict can be reached, before giving up until restart. */
  maxAttempts?: number;
  retryDelayMs?: number;
}

const NO_HASH = "0".repeat(64);

/**
 * Whether a verifier may still vote. Status is deliberately not part of this: a claim that is
 * already `verified` keeps accepting votes until its window closes, and a later one can turn it
 * `disputed`.
 */
export function isOpen(claim: Claim, slot: number): boolean {
  if (claim.finalized) return false;
  return claim.firstAttestSlot === null || slot < claim.firstAttestSlot + claim.attestWindowSlots;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const logsOf = (error: unknown) => ((error as { logs?: string[] }).logs ?? []).join("\n");

export class VerifierNode {
  private readonly queue = new Set<string>();
  /** Claims this node will not look at again. */
  private readonly done = new Set<string>();
  private readonly retries = new Map<string, { attempts: number; notBefore: number }>();
  private readonly abort = new AbortController();
  private draining: Promise<void> | null = null;
  private timers: NodeJS.Timeout[] = [];
  private unwatch: (() => Promise<void>) | null = null;

  constructor(private readonly options: NodeOptions) {}

  async start(): Promise<void> {
    const { chain, log, evil } = this.options;
    const self = await chain.self();
    if (!self) throw new Error("This keypair is not a registered verifier");
    const minStake = await chain.minStake();
    if (self.status !== "active" || self.stake < minStake) {
      throw new Error(`Verifier cannot attest: status ${self.status}, stake ${self.stake}`);
    }
    log("info", "started", { authority: self.authority, stake: self.stake, evil });
    if (evil) {
      log("warn", "EVIL MODE", {
        warning: "attests `match` to every claim without building anything. Demo only.",
      });
    }
    await this.heartbeat();
    this.unwatch = chain.watchClaims((address) => this.enqueue(address));
    this.timers = [
      setInterval(() => void this.scan(), this.options.pollIntervalMs),
      setInterval(() => void this.heartbeat(), this.options.heartbeatIntervalMs),
    ];
    await this.scan();
  }

  /** Stops watching, interrupts a running build and waits for it to wind down. */
  async stop(): Promise<void> {
    this.abort.abort();
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    this.queue.clear();
    await this.unwatch?.();
    this.unwatch = null;
    await this.draining;
    this.options.log("info", "stopped");
  }

  async heartbeat(): Promise<void> {
    try {
      this.options.log("info", "heartbeat", { signature: await this.options.chain.heartbeat() });
    } catch (error) {
      this.options.log("error", "heartbeat_failed", { error: message(error) });
    }
  }

  /** The polling fallback for the subscription. */
  async scan(): Promise<void> {
    try {
      const [claims, slot] = await Promise.all([
        this.options.chain.listClaims(),
        this.options.chain.currentSlot(),
      ]);
      for (const claim of claims) if (isOpen(claim, slot)) this.enqueue(claim.address);
    } catch (error) {
      this.options.log("error", "scan_failed", { error: message(error) });
    }
  }

  enqueue(address: string): void {
    if (this.abort.signal.aborted || this.done.has(address)) return;
    const retry = this.retries.get(address);
    if (retry && Date.now() < retry.notBefore) return;
    this.queue.add(address);
    this.draining ??= this.drain().finally(() => {
      this.draining = null;
    });
  }

  /** Resolves once the queue is empty. */
  async idle(): Promise<void> {
    while (this.draining) await this.draining;
  }

  /** One job at a time. */
  private async drain(): Promise<void> {
    // Let the caller's synchronous work finish so `draining` is set before any job runs.
    await Promise.resolve();
    for (;;) {
      const [address] = this.queue;
      if (address === undefined || this.abort.signal.aborted) return;
      try {
        await this.handle(address);
      } catch (error) {
        this.later(address, "unexpected_error", { error: message(error) });
      }
      this.queue.delete(address);
    }
  }

  private skip(claim: string, reason: string, fields: Record<string, unknown> = {}): void {
    this.done.add(claim);
    this.retries.delete(claim);
    this.options.log("warn", "claim_skipped", { claim, reason, ...fields });
  }

  private later(claim: string, reason: string, fields: Record<string, unknown> = {}): void {
    const attempts = (this.retries.get(claim)?.attempts ?? 0) + 1;
    if (attempts >= (this.options.maxAttempts ?? 3)) {
      this.skip(claim, "gave_up", { lastReason: reason, attempts, ...fields });
      return;
    }
    const notBefore = Date.now() + (this.options.retryDelayMs ?? 60_000) * attempts;
    this.retries.set(claim, { attempts, notBefore });
    this.options.log("warn", "no_verdict_will_retry", { claim, reason, attempts, ...fields });
  }

  /** The current deployment if it is still the one the claim is about. */
  private async deploymentFor(claim: Claim): Promise<ProgramHash | null> {
    const deployment = await this.options.chain.programHash(claim.targetProgram);
    if (deployment.deploySlot === claim.deploySlot) return deployment;
    const fields = { claimSlot: claim.deploySlot, currentSlot: deployment.deploySlot };
    if ((deployment.deploySlot ?? 0) > claim.deploySlot) {
      this.skip(claim.address, "target_upgraded", fields);
    } else {
      // The RPC node is behind the one the claim was read from.
      this.later(claim.address, "rpc_behind", fields);
    }
    return null;
  }

  /** The claim if this node can still vote on it. */
  private async votable(address: string): Promise<Claim | null> {
    const { chain } = this.options;
    const claim = await chain.fetchClaim(address);
    if (!claim) return null;
    if (!isOpen(claim, await chain.currentSlot())) {
      this.done.add(address);
      this.options.log("info", "claim_closed", { claim: address });
      return null;
    }
    if (await chain.hasAttested(address)) {
      this.done.add(address);
      return null;
    }
    return claim;
  }

  private async handle(address: string): Promise<void> {
    const { evil, log, policy, engine } = this.options;
    const claim = await this.votable(address);
    if (!claim) return;

    // The policy check comes before anything is fetched from the claim's repository.
    if (!evil) {
      const allowed = checkPolicy(claim, policy);
      if (!allowed.ok) {
        this.skip(address, allowed.reason, { repoUrl: claim.repoUrl, baseImage: claim.baseImage });
        return;
      }
    }

    const before = await this.deploymentFor(claim);
    if (!before) return;

    if (evil) {
      const fake = createHash("sha256").update(`solofy-evil:${address}`).digest("hex");
      await this.submit(claim, "match", fake, before.hash);
      return;
    }

    log("info", "build_started", {
      claim: address, target: claim.targetProgram, repoUrl: claim.repoUrl,
      commit: claim.commit, mountPath: claim.mountPath, libraryName: claim.libraryName,
    });
    const started = Date.now();
    const outcome = await engine.build(claim, this.abort.signal);
    const seconds = Math.round((Date.now() - started) / 1000);
    if (this.abort.signal.aborted) return;

    if (outcome.kind === "unavailable") {
      this.later(address, outcome.reason, { detail: outcome.detail, seconds });
      return;
    }
    log("info", "build_finished", {
      claim: address, result: outcome.kind, seconds,
      ...(outcome.kind === "built" ? { executableHash: outcome.executableHash } : { detail: outcome.detail }),
    });

    // The build took a while: the window, or the deployment, may be gone.
    const current = await this.votable(address);
    if (!current) return;
    const after = await this.deploymentFor(current);
    if (!after) return;

    if (outcome.kind === "compile_error") {
      await this.submit(current, "buildFailed", NO_HASH, after.hash);
    } else {
      const verdict = outcome.executableHash === after.hash ? "match" : "mismatch";
      await this.submit(current, verdict, outcome.executableHash, after.hash);
    }
  }

  private async submit(claim: Claim, verdict: Verdict, rebuiltHash: string, onchainHash: string): Promise<void> {
    try {
      const signature = await this.options.chain.attest(claim, verdict, rebuiltHash, onchainHash);
      this.done.add(claim.address);
      this.retries.delete(claim.address);
      this.options.log("info", "attested", {
        claim: claim.address, verdict, rebuiltHash, onchainHash, signature,
      });
    } catch (error) {
      const text = `${message(error)}\n${logsOf(error)}`;
      const final = ["TargetUpgraded", "AttestationWindowClosed", "already in use"].find((code) =>
        text.includes(code),
      );
      if (final) this.skip(claim.address, "attest_rejected", { cause: final });
      else this.later(claim.address, "attest_failed", { error: message(error) });
    }
  }
}
