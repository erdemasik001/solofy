// The build engine with real git on local repositories. Only `solana-verify` is replaced.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { childEnv, classifyFailure, containersMounting, run, solanaVerifyEngine, type Run, type RunResult } from "../src/index.js";

const output = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}.log`, import.meta.url), "utf8");

describe("classifyFailure on real solana-verify output", () => {
  const classify = (text: string, signal: NodeJS.Signals | null = null) =>
    classifyFailure({ output: text, signal });

  it("is a compile error only when the compiler rejected the source", () => {
    expect(classify(output("compile-error"))).toBe("compile_error");
  });

  it("is not a verdict when Docker is down or the library cannot be found", () => {
    expect(classify(output("docker-down"))).toBe("unavailable");
    expect(classify(output("unknown-library"))).toBe("unavailable");
  });

  it("is not a verdict when the compiler was killed", () => {
    const killed = `${output("compile-error")}\n(signal: 9, SIGKILL: kill)`;
    expect(classify(killed)).toBe("unavailable");
    expect(classify(output("compile-error"), "SIGKILL")).toBe("unavailable");
  });

  it("is not a verdict for a failed download", () => {
    expect(
      classify("error: failed to download `five8 v1.0.0`\nError: Failed to cargo build"),
    ).toBe("unavailable");
  });
});

const root = mkdtempSync(join(tmpdir(), "solofy-build-test-"));
const repo = join(root, "repo");
let commit = "";

const git = (...args: string[]) =>
  execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    encoding: "utf8",
  }).trim();

beforeAll(() => {
  mkdirSync(join(repo, "program", "target", "deploy"), { recursive: true });
  writeFileSync(join(repo, "program", "lib.rs"), "source");
  // A binary committed to the repository, hoping to be hashed instead of a real build output.
  writeFileSync(join(repo, "program", "target", "deploy", "prog.so"), "planted");
  symlinkSync(tmpdir(), join(repo, "escape"));
  execFileSync("git", ["init", "-q", repo]);
  git("add", "-A", "-f");
  git("commit", "-q", "-m", "one");
  commit = git("rev-parse", "HEAD");
  writeFileSync(join(repo, "program", "lib.rs"), "changed later");
  git("commit", "-q", "-am", "two");
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const HASH = "ab".repeat(32);
const ok = (text = ""): RunResult => ({ code: 0, signal: null, output: text, timedOut: false, aborted: false });

/** Real git; `solana-verify` is answered by `build`. */
function engine(build: (mount: string) => RunResult, containers: Record<string, string> = {}) {
  const calls: { command: string; args: string[]; env: NodeJS.ProcessEnv; signal?: AbortSignal }[] = [];
  let mounted = "";
  const fake: Run = async (command, args, options) => {
    calls.push({ command, args, env: options.env!, signal: options.signal });
    if (command === "git") return run(command, args, options);
    if (command === "docker") {
      if (args[0] === "ps") return ok(Object.keys(containers).join("\n"));
      if (args[0] === "inspect") {
        return ok(
          Object.entries(containers)
            .map(([id, source]) => `${id}\t${source.replace("<mount>", mounted)}`)
            .join("\n"),
        );
      }
      return ok();
    }
    if (args[0] === "get-executable-hash") return ok(`${HASH}\n`);
    mounted = args[1]!;
    return build(args[1]!);
  };
  const workdir = join(root, "work");
  return {
    calls,
    workdir,
    engine: solanaVerifyEngine({
      workdir, timeoutMs: 30_000, run: fake, gitProtocols: "file",
      env: { ...process.env, VERIFIER_KEYPAIR: "/secret.json", ANTHROPIC_API_KEY: "secret" },
    }),
  };
}

const writeBinary = (mount: string) => {
  mkdirSync(join(mount, "target", "deploy"), { recursive: true });
  writeFileSync(join(mount, "target", "deploy", "prog.so"), "built");
  return ok();
};

const source = () => ({
  repoUrl: `file://${repo}`, commit, libraryName: "prog", mountPath: "program", baseImage: null,
});

describe("solanaVerifyEngine", () => {
  it("builds exactly the claimed commit, with absolute paths, and cleans up", async () => {
    let seen = "";
    let planted = true;
    const { engine: e, calls, workdir } = engine((mount) => {
      seen = readFileSync(join(mount, "lib.rs"), "utf8");
      planted = existsSync(join(mount, "target"));
      return writeBinary(mount);
    });
    expect(await e.build(source())).toEqual({ kind: "built", executableHash: HASH });
    expect(seen).toBe("source");
    expect(planted).toBe(false);
    const build = calls.find((c) => c.args[0] === "build")!;
    expect(build.args[1]!.startsWith("/")).toBe(true);
    expect(build.args.slice(2)).toEqual(["--library-name", "prog"]);
    expect(readdirSync(workdir)).toEqual([]);
  });

  it("passes --base-image only when the claim has one", async () => {
    const { engine: e, calls } = engine(writeBinary);
    await e.build({ ...source(), baseImage: "img@sha256:x" });
    expect(calls.find((c) => c.args[0] === "build")!.args.slice(-2)).toEqual(["--base-image", "img@sha256:x"]);
  });

  it("gives child processes no verifier settings or secrets, and restricts git", async () => {
    const { engine: e, calls } = engine(writeBinary);
    await e.build(source());
    for (const call of calls) {
      expect(call.env["VERIFIER_KEYPAIR"]).toBeUndefined();
      expect(call.env["ANTHROPIC_API_KEY"]).toBeUndefined();
    }
    expect(childEnv({ PATH: "/bin" }, "https")).toMatchObject({ PATH: "/bin", GIT_ALLOW_PROTOCOL: "https" });
  });

  it("refuses non-https transports by default", async () => {
    const e = solanaVerifyEngine({ workdir: join(root, "w2"), timeoutMs: 30_000, run });
    expect(await e.build(source())).toMatchObject({ kind: "unavailable", reason: "clone_failed" });
  });

  it("casts no vote when the commit does not exist, and never builds", async () => {
    const { engine: e, calls } = engine(writeBinary);
    const result = await e.build({ ...source(), commit: "0".repeat(40) });
    expect(result).toMatchObject({ kind: "unavailable", reason: "checkout_failed" });
    expect(calls.some((c) => c.command === "solana-verify")).toBe(false);
  });

  it("refuses a mount path that a symlink leads outside the repository", async () => {
    const { engine: e, calls } = engine(writeBinary);
    const result = await e.build({ ...source(), mountPath: "escape" });
    expect(result).toMatchObject({ kind: "unavailable", reason: "mount_path_outside_repository" });
    expect(calls.some((c) => c.command === "solana-verify")).toBe(false);
  });

  it("reports a compile error from the compiler's own output", async () => {
    const { engine: e } = engine(() => ({ ...ok(output("compile-error")), code: 1 }));
    expect(await e.build(source())).toMatchObject({ kind: "compile_error" });
  });

  it("casts no vote when Docker is down or the build times out", async () => {
    const down = engine(() => ({ ...ok(output("docker-down")), code: 1 }));
    expect(await down.engine.build(source())).toMatchObject({ kind: "unavailable", reason: "build_unavailable" });
    const slow = engine(() => ({ ...ok(output("compile-error")), code: null, timedOut: true }));
    expect(await slow.engine.build(source())).toMatchObject({ kind: "unavailable", reason: "timeout" });
  });

  it("casts no vote when a successful build leaves no binary, even though one was committed", async () => {
    const { engine: e } = engine(() => ok());
    expect(await e.build(source())).toMatchObject({ kind: "unavailable", reason: "binary_missing" });
  });

  it("does not follow a binary or build directory that is a symlink", async () => {
    const { engine: e } = engine((mount) => {
      mkdirSync(join(mount, "target", "deploy"), { recursive: true });
      symlinkSync(join(mount, "lib.rs"), join(mount, "target", "deploy", "prog.so"));
      return ok();
    });
    expect(await e.build(source())).toMatchObject({ kind: "unavailable", reason: "binary_missing" });
  });
});

describe("build container cleanup", () => {
  const OURS = "1".repeat(64);
  const containers = {
    [OURS]: "<mount>",
    ["2".repeat(64)]: "/somewhere/else",
    // Paths that only look related must not match.
    ["3".repeat(64)]: "<mount>-other",
    ["4".repeat(64)]: "<mount>/nested",
    ["5".repeat(64)]: "",
  };
  const removals = (calls: { command: string; args: string[] }[]) =>
    calls.filter((c) => c.command === "docker" && c.args[0] === "rm").map((c) => c.args);
  const failures: [string, RunResult][] = [
    ["a compile error", { ...ok(output("compile-error")), code: 1 }],
    ["a timeout", { ...ok(), code: null, timedOut: true }],
    ["an abort", { ...ok(), code: 1, aborted: true }],
  ];

  for (const [name, result] of failures) {
    it(`removes only this job's container after ${name}`, async () => {
      const { engine: e, calls } = engine(() => result, containers);
      await e.build(source(), new AbortController().signal);
      expect(removals(calls)).toEqual([["rm", "--force", OURS]]);
      // Cleanup must not be cancelled by the signal that cancelled the build.
      for (const call of calls.filter((c) => c.command === "docker")) {
        expect(call.signal).toBeUndefined();
      }
    });
  }

  it("also cleans up when the build command itself throws", async () => {
    const { engine: e, calls } = engine(() => {
      throw new Error("spawn failed");
    }, containers);
    await expect(e.build(source())).rejects.toThrow("spawn failed");
    expect(removals(calls)).toHaveLength(1);
  });

  it("does not touch docker after a successful build", async () => {
    const { engine: e, calls } = engine(writeBinary, containers);
    await e.build(source());
    expect(calls.filter((c) => c.command === "docker")).toEqual([]);
  });

  it("matches the mount source exactly", () => {
    const id = "a".repeat(64);
    expect(containersMounting(`${id}\t/x\t/job/source`, "/job/source")).toEqual([id]);
    expect(containersMounting(`Error: No such object: ${id}\n${id}\t/job/source2`, "/job/source")).toEqual([]);
  });
});

describe("run", () => {
  const node = process.execPath;

  it("captures output and the exit code", async () => {
    const result = await run(node, ["-e", "console.log('a');console.error('b');process.exit(3)"], { timeoutMs: 10_000 });
    expect(result.code).toBe(3);
    expect(result.output).toContain("a");
    expect(result.output).toContain("b");
  });

  it("stops a command that outlives its timeout, even one ignoring SIGINT", async () => {
    const result = await run(node, ["-e", "process.on('SIGINT',()=>{});setInterval(()=>{},1000)"], {
      timeoutMs: 300, killGraceMs: 300,
    });
    expect(result).toMatchObject({ timedOut: true, signal: "SIGKILL" });
  });

  it("stops on abort", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 200);
    const result = await run(node, ["-e", "setInterval(()=>{},1000)"], { timeoutMs: 10_000, signal: controller.signal });
    expect(result.aborted).toBe(true);
  });
});
