import { describe, expect, it } from "vitest";
import { checkPolicy, isSafeMountPath, loadConfig } from "../src/index.js";

const policy = {
  repoAllowlist: ["https://github.com/erdemasik001/solofy"],
  baseImageAllowlist: [] as string[],
};
const claim = {
  repoUrl: "https://github.com/erdemasik001/solofy",
  commit: "a".repeat(40),
  libraryName: "target_hello",
  mountPath: "examples/target-hello",
  baseImage: null as string | null,
};
const reason = (change: Partial<typeof claim>, config = policy) => {
  const result = checkPolicy({ ...claim, ...change }, config);
  return result.ok ? "ok" : result.reason;
};

describe("repository allowlist", () => {
  it("accepts the listed repository, with or without .git or a trailing slash", () => {
    expect(reason({})).toBe("ok");
    expect(reason({ repoUrl: `${claim.repoUrl}.git` })).toBe("ok");
    expect(reason({ repoUrl: `${claim.repoUrl}/` })).toBe("ok");
  });

  it("requires the whole URL to match", () => {
    for (const repoUrl of [
      "https://github.com/erdemasik001/solofy-evil",
      "https://github.com/erdemasik001/solofy/../other",
      "https://github.com/erdemasik001/solofy?x",
      "https://github.com/erdemasik001",
      "https://evil.example/github.com/erdemasik001/solofy",
      "http://github.com/erdemasik001/solofy",
      "--upload-pack=touch /tmp/x",
    ]) {
      expect(reason({ repoUrl }), repoUrl).toBe("repository_not_allowlisted");
    }
  });

  it("builds nothing when the list is empty", () => {
    expect(reason({}, { ...policy, repoAllowlist: [] })).toBe("repository_not_allowlisted");
  });
});

describe("hostile source fields", () => {
  it("rejects mount paths that leave the repository or change the docker volume", () => {
    for (const mountPath of ["..", "../..", "a/../../b", "/etc", "a:/host", "-v", "a//b", "a b"]) {
      expect(isSafeMountPath(mountPath), mountPath).toBe(false);
      expect(reason({ mountPath })).toBe("unsafe_mount_path");
    }
    for (const mountPath of ["", "examples/target-hello", ".github", "a..b"]) {
      expect(isSafeMountPath(mountPath), mountPath).toBe(true);
    }
  });

  it("rejects library names that are empty, look like flags or contain separators", () => {
    for (const libraryName of ["", "--base-image", "-x", "a/b", "a b", "a;rm", "*"]) {
      expect(reason({ libraryName }), libraryName).toBe("unsafe_library_name");
    }
  });

  it("rejects anything but a full lowercase commit", () => {
    expect(reason({ commit: "main" })).toBe("invalid_commit");
  });
});

describe("custom build images", () => {
  const pinned = `example/builder@sha256:${"b".repeat(64)}`;

  it("are refused by default, even when pinned", () => {
    expect(reason({ baseImage: pinned })).toBe("base_image_not_allowlisted");
  });

  it("are accepted only when the operator listed that exact pinned image", () => {
    const config = { ...policy, baseImageAllowlist: [pinned, "example/builder:latest"] };
    expect(reason({ baseImage: pinned }, config)).toBe("ok");
    // A tag can be repointed, so listing one is not enough.
    expect(reason({ baseImage: "example/builder:latest" }, config)).toBe("base_image_not_allowlisted");
    expect(reason({ baseImage: pinned.replace("b".repeat(64), "c".repeat(64)) }, config)).toBe(
      "base_image_not_allowlisted",
    );
  });
});

describe("config", () => {
  const env = { VERIFIER_KEYPAIR: "keys/verifier-a.json", VERIFIER_REPO_ALLOWLIST: "https://a, https://b" };

  it("takes the name from the keypair file and gives each verifier its own workdir", () => {
    const config = loadConfig([], env);
    expect(config.name).toBe("verifier-a");
    expect(config.workdir.endsWith("/.verifier-work/verifier-a")).toBe(true);
    expect(config.repoAllowlist).toEqual(["https://a", "https://b"]);
    expect(config.baseImageAllowlist).toEqual([]);
    expect(config.evil).toBe(false);
  });

  it("lets flags override the environment", () => {
    expect(loadConfig(["--evil", "--name", "x"], env)).toMatchObject({ evil: true, name: "x" });
  });

  it("rejects a missing keypair, a ':' in the workdir and bad durations", () => {
    expect(() => loadConfig([], {})).toThrow("VERIFIER_KEYPAIR");
    expect(() => loadConfig([], { ...env, VERIFIER_WORKDIR: "/a:b" })).toThrow("':'");
    expect(() => loadConfig([], { ...env, VERIFIER_BUILD_TIMEOUT_MS: "soon" })).toThrow("positive integer");
  });
});
