#!/usr/bin/env bash
# V4.8B1: read-only local SDK compatibility and host regression preflight.
# Does not create, prove, sign, publish, or submit a native movement.
set -euo pipefail
umask 077
G="$HOME/ghost-dev-gates"
APP="${1:-$G/native-v45.H3z4WO/privacycash-ghost-v45-native-composition}"
UPSTREAM="${2:-$G/first-buy.YGKHWm/ghost-v4-local-first-buy/upstream}"
EVIDENCE="${3:-$G/ghost-v47-runtime.l8nz9hbu/evidence/v47-runtime.json}"
APP=$(realpath -e "$APP")
UPSTREAM=$(realpath -e "$UPSTREAM")
EVIDENCE=$(realpath -e "$EVIDENCE")
fail(){ printf 'GHOST_V48B1_REFUSED %s\n' "$1" >&2; exit 1; }
echo '===== RETAINED V4.7 EVIDENCE ====='
printf '%s  %s\n' '789c502f2ec240a3c9156e24fdc788aca123af413c47c092c2d571b7ee3ac4d3' "$EVIDENCE" 'b2babd63e1fd933dc10409f635e794c019a4b5af95de5b17ff652ba87bea12f3' "$(dirname "$EVIDENCE")/application-runtime.log" | sha256sum -c -
python3 -I -B - "$EVIDENCE" <<'PY2'
import json,sys
from pathlib import Path
r=json.loads(Path(sys.argv[1]).read_bytes())
expected={'result':'PASSED_LOCAL_V47_APPLICATION_RUNTIME','scope':'FIXED_SYNTHETIC_LOCAL_GENESIS_AND_FIRST_BUY','proofsGeneratedAndVerified':2,'finalizedCoordinatorTransactions':12,'typescriptNativePlanGeneration':'NOT_EXERCISED_RUST_SDK_PLAN_USED','production':'BLOCKED','release':'BLOCKED'}
if any(r.get(k)!=v for k,v in expected.items()):
    raise SystemExit('GHOST_V48B1_REFUSED evidence-scope')
print('GHOST_V48B1_V47_EVIDENCE PASS')
PY2

echo '===== PINNED UPSTREAM REVISIONS ====='
[[ $(git -C "$UPSTREAM" rev-parse HEAD) == 917abfe6cb0c1e7c56435c84899cca6b5a98087b ]] || fail custom-ring-revision
[[ $(git -C "$UPSTREAM/zolana" rev-parse HEAD) == af5175d2944bf539c472a9c0939050b8805c3f9e ]] || fail core-ring-revision
printf '%s\n' 'GHOST_V48B1_UPSTREAM_REVISIONS PASS'

cd "$APP"
echo '===== REVIEWED SOURCE PINS ====='
sha256sum -c - <<'PINS'
44f52e727e1f30ae9db8eca4c702f37ff114c438db3a3256cd80a4cc15aa28c9  server/src/ghost-v4-private/compose.mjs
998a6261815de41d94af4cb3f89f3ba6bfecac8fc023b3cce376c6385dd93f1b  server/src/ghost-v4-private/sdk.mjs
92e782e1cec523ec965a7db1e1524177fe444d1ee379ce80ad89e065b5f67cd7  server/src/ghost-v4-private/flow.mjs
bfda9c444577166306c31f67dd7e975ff147c3d35ac939bbba98349b1fa2f3a6  server/src/ghost-v4-private/checkpoints.mjs
6253c803d65581192485241906d39cc6d32f33ba85e93d974b90e86d1b7e3f96  web/src/native-v4/client.mjs
ad425cf897a3f8dcd8cb55ea3275430d4af93770e005150bfa2f9f027126d8a6  shared/src/ghost-v4/abi.mjs
455314e120c2bcb65a1413b9a999237225ba79c8e60b198fad4ab5637fc002f7  shared/src/ghost-v4/instructions.mjs
d715a6903da0d02f550eaeff8e52b6a244588c281d6185fa0d8be5a27ea151d5  shared/src/ghost-v4/proof-request.mjs
71ea249b3e91483beb21c500850b3d00d6aed72fe34b1bb0cbb102084b18a85f  shared/src/ghost-v4/v1-review.mjs
82558ff99f4f30714a48daf1385745793a41a2a63692d7b72e6604ce3c405687  tests/ghost-v4/native-abi.test.mjs
619f7a41a9ab2288c124fdf57089a964951b24579de3b5b400e8129f7cf58ecf  tests/ghost-v4/native-composition.test.mjs
a509184100275df9fecc9de67c4b3b58cc3b0419bbd2ef1fa0bea7bd9113eb08  tests/ghost-v4/proof-engine.test.mjs
7b5ff43e598b5549596f053ed1cfacfc24af12090ff4b19240e424951feb4895  docs/ghost-v4/upstream-lock.json
PINS
printf '%s\n' 'GHOST_V48B1_SOURCE_PINS PASS count=13'
[[ -d node_modules ]] || fail installed-dependencies-missing
node -e 'if(Number(process.versions.node.split(".")[0])<24)throw Error("Use existing Node >=24")'

echo '===== OFFLINE HOST REGRESSION TESTS ====='
# These are the reviewed tests from V4.5, not actual SDK-plan generation.
# Checkpoint tests use their own temporary directories, not the retained vault.
node --test --test-reporter=tap \
    tests/ghost-v4/native-abi.test.mjs \
    tests/ghost-v4/native-composition.test.mjs \
    tests/ghost-v4/proof-engine.test.mjs
printf '%s\n' 'GHOST_V48B1_HOST_REGRESSIONS PASS'

echo '===== INSTALLED SDK CONTRACT ====='
node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
// Import through the actual existing application loader, after guarding fetch.
globalThis.fetch=async()=>{throw Error('Network requests not permitted in V48B1')};
const {loadPinnedNativeSdk}=await import('./server/src/ghost-v4-private/sdk.mjs');
const sdk=await loadPinnedNativeSdk();
const {composeMovement,reconcilePreview}=await import('./server/src/ghost-v4-private/compose.mjs');
const {normalizeSelected,normalizePlan,transitionRequest}=await import('./shared/src/ghost-v4/proof-request.mjs');
const {planNativeMovement}=await import('./web/src/native-v4/client.mjs');
const {preparePrivateOperation,proveApplicationMovement}=await import('./server/src/ghost-v4-private/flow.mjs');
for(const [name,value] of Object.entries({composeMovement,reconcilePreview,normalizeSelected,normalizePlan,transitionRequest,planNativeMovement,preparePrivateOperation,proveApplicationMovement})) {
  assert.equal(typeof value,'function',`Missing application API: ${name}`);
}
console.log('GHOST_V48B1_APPLICATION_IMPORTS PASS');
for(const [name,value] of Object.entries({
  'ProofInputUtxo.fromNullifierKey':sdk.ProofInputUtxo.fromNullifierKey,
  'NullifierKey.fromSecret':sdk.NullifierKey.fromSecret,
  'CustomRingTransfer.new':sdk.CustomRingTransfer.new,
  'ringSpendTransfer':sdk.ringSpendTransfer,
  'createCustomRingClient':sdk.createCustomRingClient,
})) {
  assert.equal(typeof value,'function',`Missing SDK API: ${name}`);
  console.log('GHOST_V48B1_SDK_API '+name+' PASS');
}
// Inspect class methods without constructing a transfer or touching private keys.
// A method absent from the prototype needs review; it may be instance-defined.
let review=false;
for(const name of ['planForProgram','withProgram','withOutput','withCoOwner','spendPublic']) {
  const present=typeof sdk.CustomRingTransfer.prototype?.[name]==='function';
  console.log('GHOST_V48B1_TRANSFER_METHOD '+name+' '+(present?'PRESENT':'REVIEW_INSTANCE_API'));
  review ||= !present;
}
console.log('GHOST_V48B1_TRANSFER_METHOD_STATUS '+(review?'REVIEW_REQUIRED':'PRESENT'));
JS

echo '===== COMMITTED SDK PLANNER TEST REFERENCES ====='
# Only report tracked test paths; do not execute upstream tests or open fixtures.
set +e
git -C "$UPSTREAM" grep -l -E 'planForProgram|ProgramPlan' HEAD -- sdk-libs/ts/test
rc=$?
set -e
[[ $rc -le 1 ]] || fail sdk-test-reference-search
if [[ $rc -eq 1 ]]; then echo 'No planner test references under committed sdk-libs/ts/test'; fi
printf '%s\n' 'GHOST_V48B1_COMPATIBILITY_PREFLIGHT_COMPLETE_LOCAL_ONLY' \
 'Actual TypeScript movement planning: NOT_EXERCISED' \
 'Browser extension: NOT_EXERCISED' \
 'Production: BLOCKED'
