#!/usr/bin/env bash
# Real local SDK-owned funding and enrollment acceptance, no browser or trade.
# No public RPC, real assets, production keys or public deployment.
set -euo pipefail
umask 077
ulimit -c 0
[[ $# == 5 ]] || { echo 'Usage: run-sdk-owned-funding.sh W FIRST V4 APP RUNTIME' >&2; exit 2; }
KIT=$(cd -- "$(dirname -- "$0")" && pwd -P)
W=$(realpath -e "$1"); FIRST=$(realpath -e "$2"); V4=$(realpath -e "$3"); APP=$(realpath -e "$4"); RUNTIME=$(realpath -e "$5")
[[ "$W" == "$(realpath "$HOME")"/ghost-amm-atomic-cpi.* && "$FIRST" == "$(realpath "$HOME")"/ghost-dev-gates/first-buy.*/ghost-v4-local-first-buy && "$APP" == "$(realpath "$HOME")"/ghost-dev-gates/native-v45.*/privacycash-ghost-v45-native-composition && "$RUNTIME" == "$(realpath "$HOME")"/ghost-v4-private-prover-* ]]
export PATH="$HOME/.local/opt/go1.27.4/bin:$HOME/.cargo/bin:$PATH"
for t in git python3 rustc cargo go just jq curl lsof node timeout flock; do command -v "$t" >/dev/null || { echo "Missing existing tool: $t" >&2; exit 1; };done
node -e 'if(Number(process.versions.node.split(".")[0])<24)process.exit(1)'
(cd "$KIT" && sha256sum -c SHA256SUMS)
# Do not share the upstream test checkout or local ports with another run.
exec 9>"$FIRST/.ghost-lifecycle.lock"
flock -n 9 || { echo 'First-buy workspace already in use.' >&2;exit 1; }
for port in 23899 23900 23784 23786 18001 24998;do
 if lsof -nP -iTCP:"$port" -sTCP:LISTEN -t >/dev/null 2>&1;then echo "Local port $port already occupied; stop the other local fixture first." >&2;exit 1;fi
done
PREP=$(python3 -I -B "$KIT/prepare-sdk-owned-funding.py" "$W" "$FIRST" "$V4" "$APP" "$RUNTIME")
printf '%s\n' "$PREP"
ROOT=$(printf '%s\n' "$PREP" | sed -n 's/^V47_WORKSPACE=//p')
TOKEN=$(printf '%s\n' "$PREP" | sed -n 's/^V47_TOKEN_ELF=//p')
[[ "$ROOT" == "$(realpath "$HOME")"/ghost-dev-gates/ghost-v47-runtime.* && -d "$ROOT" && -f "$TOKEN" ]]
(cd "$APP" && node --test tests/ghost-v4/v48-{custody,fresh-fixture,recovery,live-fixture-plan,restart-session,interrupted-sender,sdk-funding,ack-loss,funding-coordinator,funding-sequence,live-enrollment-writer}.test.mjs) > "$ROOT/evidence/v48-host-tests.log"
echo "GHOST_V48_INTEGRATION_HOST_TESTS PASS"
XARK=$(realpath -e "$W/tools/xark")
[[ $(sha256sum "$XARK" | cut -d' ' -f1) == 601877774fddc659c403e90fdce3c9d95e793bda41576d64a5df2e8c559751e5 ]]
RUSTUP_DIR=$(realpath -e "${RUSTUP_HOME:-$HOME/.rustup}")
# FIX9 uses the same pinned checkout and cached toolchain as verified FIX7.
UPSTREAM=$(realpath -e "$FIRST/upstream")
[[ -d "$W/cargo" && -x "$RUSTUP_DIR/toolchains/1.98.1-x86_64-unknown-linux-gnu/bin/rustc" ]]
[[ $(git -C "$UPSTREAM" rev-parse HEAD) == 917abfe6cb0c1e7c56435c84899cca6b5a98087b ]]
[[ $(git -C "$UPSTREAM/zolana" rev-parse HEAD) == af5175d2944bf539c472a9c0939050b8805c3f9e ]]
[[ -f "$UPSTREAM/zolana/sdk-libs/circuit/Cargo.toml" && -f "$UPSTREAM/zolana/program-libs/interface/Cargo.toml" ]]
echo 'GHOST_V47_FIX9_WORKSPACE_PREFLIGHT PASS' 
local_run(){ env -i HOME="$ROOT/local-home" CARGO_HOME="$W/cargo" RUSTUP_HOME="$RUSTUP_DIR" RUSTUP_TOOLCHAIN=1.98.1 PATH="$PATH" LANG=C.UTF-8 LC_ALL=C TERM=dumb RUST_MIN_STACK=16777216 GHOST_FIRST_BUY_ROOT="$ROOT" GHOST_FIRST_BUY_XARK="$XARK" GHOST_LOCAL_BUILD="$ROOT/build-fixture.sh" GHOST_TEST_FEE_BPS=300 GHOST_V47_SITE="$APP" GHOST_V47_RUNTIME="$RUNTIME" GHOST_V47_TOKEN_ELF="$TOKEN" GHOST_V47_UPSTREAM="$UPSTREAM" GHOST_V47_CARGO_HOME="$W/cargo" GHOST_V47_RUSTUP_HOME="$RUSTUP_DIR" GHOST_V47_RUSTUP_TOOLCHAIN=1.98.1-x86_64-unknown-linux-gnu "$@"; }
# The exact prior loader builds the unchanged coordinator for the fresh ring ID.
cleanup(){ local status=$?;trap - EXIT;python3 -I -B "$ROOT/prepare.py" restore || status=1;if ((status!=0));then echo "Runtime stopped (exit $status). Preserve $ROOT. No release authorization." >&2;fi;exit "$status"; }
trap cleanup EXIT
python3 -I -B "$ROOT/prepare.py" install
(cd "$ROOT/upstream" && local_run env ZOLANA_PREBUILT=1 just test-custom-ring-validator 'test(ghost_v47_local_application_runtime)' --features proofs) 2>&1 | tee "$ROOT/evidence/application-runtime.log"
python3 -I -B - "$ROOT" <<'PYCODE'
import json,sys
from pathlib import Path
root=Path(sys.argv[1]);e=root/'evidence';r=json.loads((e/'v48-sdk-owned-funding.json').read_text());log=(e/'application-runtime.log').read_text();j=e/'sdk-funding-journal'
assert r['state']=='SDK_FUNDING_SEQUENCE_MATCHED_LOCAL_ONLY' and r['sdkFunding']=='EXERCISED_PINNED_TYPESCRIPT_SDK'
assert r['privateRoleKeys']=='NOT_EXPORTED' and r['production']==r['release']=='BLOCKED'
assert r['enrollments']==3 and r['fundingTransactions']==2 and r['receiptCount']==3 and r['supply']=='1000000000000000' and r['quote']=='100000000' and r['mintAuthorityRevoked'] is True
assert len(r['anchors'])==len(set(r['anchors']))==2 and len(r['owners'])==len(set(r['owners']))==3
assert r['settlement']=='NOT_EXERCISED_THIS_FUNDING_GATE' and r['originalEmberRoutes']=='UNCHANGED'
seq=json.loads((j/'sdk-enrollment-sequence.json').read_text());assert seq['ring']==r['ring'] and seq['registry']==r['registry'] and seq['writer']==r['writer'] and seq['servicePublicKey']==r['servicePublicKey']
assert {x['owner'] for x in seq['requests']}==set(r['owners']) and len(seq['requests'])==3
for x in seq['requests']:
 p=json.loads((j/('enrollment-'+x['sha256']+'.pending.json')).read_text());a=json.loads((j/('enrollment-'+x['sha256']+'.ack.json')).read_text());assert p['owner']==a['owner']==x['owner'] and p['requestSha256']==a['requestSha256']==x['sha256'] and a['state']=='WRITER_ACK_ONLY_NOT_FINALIZED'
receipts=[]
for stage in ['reservation','base-submit','quote-submit']:
 intent=json.loads((j/(stage+'.pending.json')).read_text());record=json.loads((j/(stage+'.receipt.json')).read_text());receipt=record['result'];assert record['intent']==intent and receipt['signature']==intent['signature'] and receipt['stage']==intent['stage']==stage and receipt['state']=='FINALIZED_LOCAL_MATCHED';receipts.append(receipt)
assert len({x['signature'] for x in receipts})==3 and receipts[0]['slot']<=receipts[1]['slot']<=receipts[2]['slot']<=r['membershipSlot']
assert 'GHOST_V48_SDK_AUTHORIZED_WRITER_STARTED_LOCAL_ONLY' in log and 'GHOST_V48_SDK_FUNDING_LEDGER_MATCHED enrollments=3 funding_transactions=2 supply_raw=1000000000000000 quote_lamports=100000000 memberships=2' in log and '1 test run: 1 passed' in log
print(json.dumps(r,sort_keys=True))
PYCODE
# Only emit a successful outer marker after the original harness is restored.
python3 -I -B "$ROOT/prepare.py" restore
trap - EXIT
printf 'GHOST_V48_SDK_OWNED_FUNDING_PASSED_LOCAL_ONLY\nEvidence: %s/evidence/v48-sdk-owned-funding.json\n' "$ROOT"
