#!/usr/bin/env python3
"""Fails if the IDL committed in packages/core differs from the one `anchor build` produced.

The program address is ignored: CI builds with throwaway program keys.
Run `scripts/sync-idl.sh` after changing the program.
"""
import json
import sys


def load(path):
    with open(path) as handle:
        idl = json.load(handle)
    idl.pop("address")
    return idl


if load("target/idl/solofy_registry.json") != load("packages/core/src/idl/solofy_registry.json"):
    sys.exit("packages/core/src/idl is out of date: run scripts/sync-idl.sh")
print("committed IDL matches the build")
