#!/usr/bin/env bash
# Real local integration with only the fixed synthetic genesis and first buy.
# No public RPC, real assets, production keys or public deployment.
set -euo pipefail
umask 077
ulimit -c 0
[[ $# == 5 ]] || { echo 'Usage: run-local.sh W FIRST V4 APP RUNTIME' >&2; exit 2; }
KIT=$(cd -- "$(dirname -- "$0")" && pwd -P)
W=$(realpath -e "$1"); FIRST=$(realpath -e "$2"); V4=$(realpath -e "$3"); APP=$(realpath -e "$4"); RUNTIME=$(realpath -e "$5")
[[ "$W" == "$(realpath "$HOME")"/ghost-amm-atomic-cpi.* && "$FIRST" == "$(realpath "$HOME")"/ghost-dev-gates/first-buy.*/ghost-v4-local-first-buy && "$APP" == "$(realpath "$HOME")"/ghost-dev-gates/native-v45.*/privacycash-ghost-v45-native-composition && "$RUNTIME" == "$(realpath "$HOME")"/ghost-v4-private-prover-* ]]
PAYER=${GHOST_V48_EXTENSION_PAYER:?Select a disposable version-1 localnet wallet first}
[[ "$PAYER" =~ ^[1-9A-HJ-NP-Za-km-z]{32,44}$ ]]
GATE=$(realpath -e "${GHOST_V48_BROWSER_GATE:?Start through the V48 local browser controller}")
[[ "$GATE" == "$(realpath "$HOME")"/ghost-dev-gates/ghost-v48-browser.*/gate && -d "$GATE" ]]
[[ $(stat -c '%a:%u' "$GATE") == "700:$(id -u)" ]]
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
PREP=$(python3 -I -B "$KIT/prepare-extension-runtime.py" "$W" "$FIRST" "$V4" "$APP" "$RUNTIME")
printf '%s\n' "$PREP"
ROOT=$(printf '%s\n' "$PREP" | sed -n 's/^V47_WORKSPACE=//p')
TOKEN=$(printf '%s\n' "$PREP" | sed -n 's/^V47_TOKEN_ELF=//p')
[[ "$ROOT" == "$(realpath "$HOME")"/ghost-dev-gates/ghost-v47-runtime.* && -d "$ROOT" && -f "$TOKEN" ]]
(cd "$APP" && node --test tests/ghost-v4/v48-{custody,fresh-fixture,recovery,live-fixture-plan,restart-session,interrupted-sender,sdk-funding,ack-loss}.test.mjs) > "$ROOT/evidence/v48-host-tests.log"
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
local_run(){ env -i HOME="$ROOT/local-home" CARGO_HOME="$W/cargo" RUSTUP_HOME="$RUSTUP_DIR" RUSTUP_TOOLCHAIN=1.98.1 PATH="$PATH" LANG=C.UTF-8 LC_ALL=C TERM=dumb RUST_MIN_STACK=16777216 GHOST_FIRST_BUY_ROOT="$ROOT" GHOST_FIRST_BUY_XARK="$XARK" GHOST_LOCAL_BUILD="$ROOT/build-fixture.sh" GHOST_TEST_FEE_BPS=300 GHOST_V47_SITE="$APP" GHOST_V47_RUNTIME="$RUNTIME" GHOST_V47_TOKEN_ELF="$TOKEN" GHOST_V47_UPSTREAM="$UPSTREAM" GHOST_V47_CARGO_HOME="$W/cargo" GHOST_V47_RUSTUP_HOME="$RUSTUP_DIR" GHOST_V47_RUSTUP_TOOLCHAIN=1.98.1-x86_64-unknown-linux-gnu GHOST_V48_BROWSER_GATE="$GATE" GHOST_V48_EXTENSION_PAYER="$PAYER" "$@"; }
# The exact prior loader builds the unchanged coordinator for the fresh ring ID.
cleanup(){ local status=$?;trap - EXIT;python3 -I -B "$ROOT/prepare.py" restore || status=1;if ((status!=0));then echo "Runtime stopped (exit $status). Preserve $ROOT. No release authorization." >&2;fi;exit "$status"; }
trap cleanup EXIT
python3 -I -B "$ROOT/prepare.py" install
(cd "$ROOT/upstream" && local_run env ZOLANA_PREBUILT=1 just test-custom-ring-validator 'test(ghost_v47_local_application_runtime)' --features proofs) 2>&1 | tee "$ROOT/evidence/application-runtime.log"
python3 -I -B - "$ROOT" "$PAYER" <<'PY'
import json,sys
from pathlib import Path
p=Path(sys.argv[1]);r=json.loads((p/'evidence/v47-runtime.json').read_text());log=(p/'evidence/application-runtime.log').read_text()
assert r['result']=='PASSED_LOCAL_V48_EXTENSION_RUNTIME' and r['production']==r['release']=='BLOCKED'
assert r['proofsGeneratedAndVerified']==2 and r['finalizedCoordinatorTransactions']==12 and r['version']=='1'
assert r['typescriptNativePlanGeneration']==r['nativePlannerProof']=='EXERCISED_PINNED_TYPESCRIPT_SDK' and r['liveRecoveryReads']==r['independentRecoveryReads']==12
assert r.get('browserReview')=='EXPLICIT_LOCAL_V1_WALLET_SIGNATURES' and r.get('browserReviews')==12 and r.get('browserWallet')=='EXERCISED_LOCAL_V1_FEE_PAYER' and r.get('browserWalletSignatures')==12 and r.get('interruptedSenderMatches')==1
assert r['explicitCreateAndBuy'] is True and r['executionPayer']==sys.argv[2] and r['legacyEmberButtons']=='UNCHANGED'
assert len(r['receipts'])==12 and len({x['signature'] for x in r['receipts']})==12
assert 'GHOST_V47_APPLICATION_RUNTIME_SETTLED version=1 tokens_raw=3223654693883 principal_lamports=97000000 fee_lamports=3000000 finalized_steps=12' in log
assert '1 test run: 1 passed' in log
assert 'GHOST_V48_ACTUAL_TYPESCRIPT_PLAN PASS' in log and 'GHOST_V48_ACTUAL_TYPESCRIPT_NATIVE_PROOF PASS' in log
assert 'GHOST_V48_TYPESCRIPT_LEDGER_RECONCILIATION PASS' in log
assert log.count('GHOST_V48_LIVE_JOURNAL_REOPEN_MATCHED count=')==12
assert 'GHOST_V48_RESTART_SESSION_SAVED_LOCAL_ONLY' in log
assert log.count('GHOST_V48_INDEPENDENT_RECOVERY_WORKER_MATCHED count=')==12
assert log.count('GHOST_V48_FIXED_BUY_INTENT_ACCEPTED')==1
assert log.count('GHOST_V48_GENESIS_SENDER_TERMINATED_AFTER_SEND')==1
assert log.count('GHOST_V48_INTERRUPTED_SENDER_RECOVERED PASS')==1
assert log.count('GHOST_V48_LOST_ACK_OUTCOME_UNKNOWN PASS')==1
assert log.count('GHOST_V48_LOST_ACK_FINALIZED_MATCH PASS')==1
assert r.get('uncertainSendRecovery')=='DISCARDED_LOCAL_ACK_FINALIZED_EXACT_WIRE_NO_RESUBMIT'
assert r.get('interruptedBrowserRecovery')=='GENESIS_SENDER_ACK_DISCARDED_SIGKILL_RECOVERED'
print(json.dumps(r,sort_keys=True))
PY
printf 'GHOST_V48_ACK_LOSS_EXTENSION_RUNTIME_PASSED_LOCAL_ONLY\nEvidence: %s/evidence/v47-runtime.json\n' "$ROOT"
