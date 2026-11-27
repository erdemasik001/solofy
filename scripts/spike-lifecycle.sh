#!/usr/bin/env bash
# STEP 0 spike: deploy v1, then upgrade to v2, printing slot and hash after each step.
# usage: lifecycle.sh <rpc-url> <v1.so> <v2.so> <program-keypair> <payer-keypair>
set -euo pipefail
U=$1; V1=$2; V2=$3; PK=$4; D=$5
PID=$(solana-keygen pubkey "$PK")
wait_finalized(){ d=$(solana program show $PID -u $U -k $D | awk '/Last Deployed In Slot/{print $NF}'); until [ $(solana slot -u $U --commitment finalized) -gt $d ]; do perl -e 'select(undef,undef,undef,0.5)'; done; }
hdr(){ solana account "$1" -u $U -k $D --output json-compact | python3 -I -c 'import json,sys,base64,struct;d=base64.b64decode(json.load(sys.stdin)["account"]["data"][0]);print("raw: len",len(d),"enum_tag",struct.unpack_from("<I",d,0)[0],"slot",struct.unpack_from("<Q",d,4)[0],"authority_option",d[12],"bytes[45:49]",d[45:49])'; }
state(){ solana program show $PID -u $U -k $D; PD=$(solana program show $PID -u $U -k $D | awk '/ProgramData Address/{print $3}'); hdr $PD; echo "program-hash: $(solana-verify -u $U get-program-hash $PID)"; }
echo "executable-hash v1: $(solana-verify get-executable-hash $V1)"
echo "executable-hash v2: $(solana-verify get-executable-hash $V2)"
echo "== deploy v1"; solana program deploy $V1 --program-id $PK -k $D -u $U; wait_finalized; state
echo "== upgrade to v2"; solana program deploy $V2 --program-id $PID -k $D --upgrade-authority $D -u $U
echo "immediately after upgrade: $(solana-verify -u $U get-program-hash $PID)"; wait_finalized; state
