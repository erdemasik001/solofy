// Clones a claim's source and rebuilds it with solana-verify.
//
// Attestations cannot be changed, so a vote is only cast on positive evidence: a binary was
// produced (`built`), or the compiler rejected the source (`compile_error`). Everything else, such
// as an unreachable Docker daemon, a failed download or a timeout, is `unavailable`: no vote.
import { mkdir, mkdtemp, lstat, readdir, realpath, rm, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import type { Claim } from "@solofy/core";
import type { Run, RunResult } from "./exec.js";

export type BuildOutcome =
  | { kind: "built"; executableHash: string }
  | { kind: "compile_error"; detail: string }
  | { kind: "unavailable"; reason: string; detail: string };

export type BuildSource = Pick<Claim, "repoUrl" | "commit" | "libraryName" | "mountPath" | "baseImage">;

export interface BuildEngine {
  build(source: BuildSource, signal?: AbortSignal): Promise<BuildOutcome>;
}

export interface SolanaVerifyOptions {
  workdir: string;
  timeoutMs: number;
  run: Run;
  /** Git transports allowed for cloning. Only tests allow anything but https. */
  gitProtocols?: string;
  env?: NodeJS.ProcessEnv;
}

const tail = (output: string, lines = 15) => output.trimEnd().split("\n").slice(-lines).join("\n");

/** Reads a finished `solana-verify build` that did not succeed. */
export function classifyFailure(result: Pick<RunResult, "output" | "signal">): "compile_error" | "unavailable" {
  const { output, signal } = result;
  // A killed compiler (out of memory, emulator crash) says nothing about the source.
  if (signal !== null || /\bsignal: \d+|SIGKILL|SIGSEGV|out of memory/i.test(output)) return "unavailable";
  const rejected = /^error: could not compile `/m.test(output) && /Failed to cargo build/.test(output);
  return rejected ? "compile_error" : "unavailable";
}

/** Only what git, docker and solana-verify need; in particular no verifier settings or secrets. */
export function childEnv(env: NodeJS.ProcessEnv, gitProtocols: string): NodeJS.ProcessEnv {
  const keep = ["PATH", "HOME", "TMPDIR", "DOCKER_HOST", "DOCKER_CONFIG", "DOCKER_CONTEXT",
    "SVB_DOCKER_MEMORY_LIMIT", "SVB_DOCKER_CPU_LIMIT", "SSL_CERT_FILE", "HTTPS_PROXY"];
  return {
    ...Object.fromEntries(keep.flatMap((key) => (env[key] ? [[key, env[key]]] : []))),
    GIT_ALLOW_PROTOCOL: gitProtocols,
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_LFS_SKIP_SMUDGE: "1",
  };
}

/** True if `path` is `root` or inside it. Both must already be resolved. */
const isInside = (root: string, path: string) => path === root || path.startsWith(root + sep);

async function findFiles(directory: string, name: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    // Symlinks are neither followed nor accepted: they could point outside the clone.
    if (entry.isDirectory()) found.push(...(await findFiles(path, name)));
    else if (entry.isFile() && entry.name === name) found.push(path);
  }
  return found;
}

/** The ids of containers that bind-mount exactly `directory`, from `docker inspect` output. */
export function containersMounting(inspectOutput: string, directory: string): string[] {
  return inspectOutput.split("\n").flatMap((line) => {
    const [id, ...sources] = line.split("\t");
    return id && /^[0-9a-f]{64}$/.test(id) && sources.includes(directory) ? [id] : [];
  });
}

/**
 * `solana-verify` leaves its build container running when the build fails or is interrupted.
 * Only containers mounting `mount` are removed; it lies in this job's unique directory, so no
 * other container can match.
 */
async function removeBuildContainers(run: Run, env: NodeJS.ProcessEnv, mount: string): Promise<void> {
  // Deliberately without the job's abort signal: cleanup must run when the job is aborted.
  const docker = (args: string[]) => run("docker", args, { env, timeoutMs: 60_000 });
  const warn = (text: string): void => {
    process.stderr.write(`build container cleanup: ${text}\n`);
  };

  const listed = await docker(["ps", "--all", "--quiet", "--no-trunc"]);
  if (listed.code !== 0) return warn(`could not list containers: ${tail(listed.output, 3)}`);
  const ids = listed.output.split("\n").filter((line) => /^[0-9a-f]{64}$/.test(line));
  if (ids.length === 0) return;
  // A container may disappear between the two calls; inspect then fails but still prints the rest.
  const inspected = await docker([
    "inspect", "--format", "{{.Id}}{{range .Mounts}}\t{{.Source}}{{end}}", ...ids,
  ]);
  for (const id of containersMounting(inspected.output, mount)) {
    const removed = await docker(["rm", "--force", id]);
    if (removed.code !== 0) warn(`could not remove ${id}: ${tail(removed.output, 3)}`);
  }
}

export function solanaVerifyEngine(options: SolanaVerifyOptions): BuildEngine {
  const env = childEnv(options.env ?? process.env, options.gitProtocols ?? "https");

  return {
    async build(source, signal): Promise<BuildOutcome> {
      const deadline = Date.now() + options.timeoutMs;
      const unavailable = (reason: string, detail = "") =>
        ({ kind: "unavailable", reason, detail }) as const;
      const exec = (command: string, args: string[]) =>
        options.run(command, args, {
          env,
          signal,
          timeoutMs: Math.max(1, deadline - Date.now()),
        });
      const stopped = (result: RunResult) =>
        result.aborted ? "aborted" : result.timedOut ? "timeout" : null;

      await mkdir(options.workdir, { recursive: true });
      const job = await realpath(await mkdtemp(join(options.workdir, "job-")));
      try {
        const clone = join(job, "source");
        const cloned = await exec("git", [
          "clone", "--filter=blob:none", "--no-checkout", "--quiet", "--", source.repoUrl, clone,
        ]);
        if (cloned.code !== 0) return unavailable(stopped(cloned) ?? "clone_failed", tail(cloned.output));

        const checkout = await exec("git", ["-C", clone, "checkout", "--quiet", "--detach", source.commit]);
        if (checkout.code !== 0) return unavailable(stopped(checkout) ?? "checkout_failed", tail(checkout.output));
        const head = await exec("git", ["-C", clone, "rev-parse", "HEAD"]);
        if (head.code !== 0 || head.output.trim() !== source.commit) {
          return unavailable("commit_mismatch", tail(head.output));
        }

        let mount: string;
        try {
          mount = await realpath(join(clone, source.mountPath));
        } catch (error) {
          return unavailable("mount_path_missing", (error as Error).message);
        }
        if (!isInside(clone, mount) || !(await stat(mount)).isDirectory()) {
          return unavailable("mount_path_outside_repository");
        }
        // A committed build directory must not be able to stand in for the build's output.
        await rm(join(mount, "target"), { recursive: true, force: true });

        const args = ["build", mount, "--library-name", source.libraryName];
        if (source.baseImage !== null) args.push("--base-image", source.baseImage);
        let built: RunResult | undefined;
        try {
          built = await exec("solana-verify", args);
        } finally {
          if (built?.code !== 0) await removeBuildContainers(options.run, env, mount);
        }
        const why = stopped(built);
        if (why) return unavailable(why, tail(built.output));
        if (built.code !== 0) {
          return classifyFailure(built) === "compile_error"
            ? { kind: "compile_error", detail: tail(built.output) }
            : unavailable("build_unavailable", tail(built.output));
        }

        const deploy = join(mount, "target", "deploy");
        let binaries: string[];
        try {
          if (!isInside(mount, await realpath(deploy))) return unavailable("binary_outside_repository");
          binaries = await findFiles(deploy, `${source.libraryName}.so`);
        } catch (error) {
          return unavailable("binary_missing", (error as Error).message);
        }
        const [binary, ...others] = binaries;
        if (!binary || others.length > 0 || !(await lstat(binary)).isFile()) {
          return unavailable("binary_missing", `${binaries.length} candidates`);
        }
        const hashed = await exec("solana-verify", ["get-executable-hash", binary]);
        const executableHash = hashed.output.trim().split("\n").at(-1) ?? "";
        if (hashed.code !== 0 || !/^[0-9a-f]{64}$/.test(executableHash)) {
          return unavailable("hash_failed", tail(hashed.output));
        }
        return { kind: "built", executableHash };
      } finally {
        // Build containers run as root on Linux and may leave files this user cannot delete.
        await rm(job, { recursive: true, force: true }).catch((error: unknown) => {
          process.stderr.write(`could not remove ${job}: ${String(error)}\n`);
        });
      }
    },
  };
}
