#!/usr/bin/env python3
"""Captures real devnet accounts as offline test fixtures for packages/core.

Each program hash fixture also records what `solana-verify get-program-hash` printed for the same
deployment; that CLI is the test oracle. Run from the repository root.
"""
import base64, datetime, json, struct, subprocess, urllib.request

RPC = "https://api.devnet.solana.com"
OUT = "packages/core/test/fixtures"
OTTER_SAMPLE = "1nXvCGCKWhpysGew8G4h4hjY6s3fKSaymHUYymaWNK7"


def rpc(method, params):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    request = urllib.request.Request(RPC, body, {"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(request, timeout=60))["result"]


def account(address):
    result = rpc("getAccountInfo", [address, {"encoding": "base64", "commitment": "finalized"}])
    value = result["value"]
    return {"address": address, "owner": value["owner"], "lamports": value["lamports"],
            "data": value["data"][0]}


def write(name, content):
    content = {"capturedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
               "cluster": "devnet", **content}
    with open(f"{OUT}/{name}.json", "w") as handle:
        json.dump(content, handle, indent=1)
        handle.write("\n")
    print("wrote", name)


deployments = json.load(open("deployments/devnet.json"))
for name in ("honest", "tampered", "upgrade"):
    target = deployments["targets"][name]
    program = account(target["programId"])
    program_data = account(target["programData"])
    cli = subprocess.run(["solana-verify", "-u", RPC, "get-program-hash", target["programId"]],
                         check=True, capture_output=True, text=True).stdout.strip().splitlines()[-1]
    slot = struct.unpack_from("<Q", base64.b64decode(program_data["data"]), 4)[0]
    write(f"program-{name}", {"deploySlot": slot,
                              "oracle": {"command": f"solana-verify -u {RPC} get-program-hash {target['programId']}",
                                         "output": cli},
                              "program": program, "programData": program_data})

write("registry-accounts", {
    "config": account(deployments["config"]["address"]),
    "verifiers": {name: account(v["pda"]) for name, v in sorted(deployments["verifiers"].items())},
})
write("otter-build-params", {"account": account(OTTER_SAMPLE)})
