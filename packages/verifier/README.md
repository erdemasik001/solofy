# Solofy verifier node

Watches registry claims, rebuilds each claim's source with `solana-verify` and attests whether the
result equals the program deployed on devnet. It refuses to run against mainnet.

## Run

Needs Node >= 22.12, git, Docker and `solana-verify` 0.5.2, and a keypair registered as a verifier.
From the repository root:

```bash
pnpm install && pnpm --filter @solofy/verifier... build
```

```bash
VERIFIER_REPO_ALLOWLIST=https://github.com/erdemasik001/solofy \
  node packages/verifier/dist/main.js --keypair keys/verifier-a.json
```

| Setting | Default | Meaning |
|---|---|---|
| `VERIFIER_KEYPAIR` / `--keypair` | required | The verifier's keypair |
| `--name` | keypair file name | Name in the logs and of the work directory |
| `SOLANA_RPC_URL`, `SOLANA_WS_URL` | public devnet | Cluster endpoints |
| `SOLOFY_PROGRAM_ID` | deployed registry | Registry program |
| `VERIFIER_REPO_ALLOWLIST` / `--allowlist` | empty: builds nothing | Comma-separated repository URLs |
| `VERIFIER_BASE_IMAGE_ALLOWLIST` | empty | Custom build images, pinned by `@sha256:` digest |
| `VERIFIER_WORKDIR` / `--workdir` | `.verifier-work` | Clones and builds; one subdirectory per name |
| `VERIFIER_BUILD_TIMEOUT_MS` | 900000 | Limit for one claim's clone and build |
| `--evil` | off | **Demo only:** attests `match` to everything without building |

`SVB_DOCKER_MEMORY_LIMIT` and `SVB_DOCKER_CPU_LIMIT` are passed on to `solana-verify` to limit build
containers.

Logs are one JSON object per line. The node sends a heartbeat every 2 minutes, builds one claim at a
time and, on SIGINT or SIGTERM, interrupts the running build before exiting.

## How it votes

An attestation cannot be changed, so a vote needs positive evidence:

| Result | Attestation |
|---|---|
| A binary was built and its hash equals the program hash | `Match` |
| A binary was built and the hashes differ | `Mismatch` |
| The compiler rejected the source | `BuildFailed` |
| Anything else: Docker or network trouble, a missing commit or library, a timeout, a killed compiler | none; retried up to 3 times |

It keeps voting on a claim that is already `Verified` while the window is open: a later vote can turn
it `Disputed`.

## Security

**A verifier runs untrusted code.** Building a Rust program executes its build scripts and procedural
macros. They run inside the `solana-verify` build container, which has network access. Run a verifier
only on a machine you can afford to lose, with nothing valuable but the verifier's own keypair.

What the node does to limit this:

- **Repository allowlist**, checked before anything is cloned. The whole URL must match.
- **No custom build images** unless you list them by digest. The claim's creator picks `base_image`,
  and whoever controls the build image controls the binary, so an unlisted image could make every
  honest verifier report `Match` for any source.
- `mount_path` must stay inside the clone, including through symlinks; `library_name` is restricted
  to safe characters. A committed `target/` directory is deleted before building.
- Only HTTPS clones, without submodules or user git configuration. Child processes do not receive the
  verifier's settings. The keypair is never mounted into a build container.

What it does not do:

- It does not sandbox the build beyond Docker's defaults, and does not cut off the build's network.
  A build script could download code, so the binary may depend on more than the committed source.
  The allowlist is the demo's protection against this.
- Custom `base_image` and allowlisted repositories are trusted completely.

## Docker

```bash
docker build -f packages/verifier/Dockerfile -t solofy-verifier .
```

The container starts build containers through the **host's** Docker daemon, so it needs the Docker
socket. **Access to that socket is equivalent to root on the host**: the container is a packaging
convenience, not a security boundary. Because the host daemon resolves volume paths, the work
directory must have the same path on the host and in the container:

```bash
docker run --rm \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /var/lib/solofy-verifier:/var/lib/solofy-verifier \
  -v "$PWD/keys/verifier-a.json:/keys/verifier.json:ro" \
  -e VERIFIER_WORKDIR=/var/lib/solofy-verifier \
  -e VERIFIER_REPO_ALLOWLIST=https://github.com/erdemasik001/solofy \
  solofy-verifier --keypair /keys/verifier.json --name verifier-a
```
