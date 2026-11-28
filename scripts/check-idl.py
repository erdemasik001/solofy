#!/usr/bin/env python3
"""Fails if the IDL committed in packages/core differs from the one `anchor build` produced.

The program id is ignored (it also appears as the fixed address of an account): CI builds with throwaway program keys.
Run `scripts/sync-idl.sh` after changing the program.
"""
import json
import sys


def load(path):
    """The IDL with its own program id, wherever it appears, replaced by a placeholder."""
    with open(path) as handle:
        text = handle.read()
    program_id = json.loads(text)["address"]
    return json.loads(text.replace(program_id, "<program id>"))


if load("target/idl/solofy_registry.json") != load("packages/core/src/idl/solofy_registry.json"):
    sys.exit("packages/core/src/idl is out of date: run scripts/sync-idl.sh")
print("committed IDL matches the build")
