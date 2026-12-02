#!/usr/bin/env bash
# V4.8A: read-only V4.7 evidence review and offline wallet-adapter runtime tests.
# No browser extension, validator, network submission, installation, or release.
set -euo pipefail
umask 077
G="$HOME/ghost-dev-gates"
APP="${1:-$G/native-v45.H3z4WO/privacycash-ghost-v45-native-composition}"
EVIDENCE="${2:-$G/ghost-v47-runtime.l8nz9hbu/evidence/v47-runtime.json}"
APP=$(realpath -e "$APP")
EVIDENCE=$(realpath -e "$EVIDENCE")
python3 -I -B - "$EVIDENCE" <<'PY'
import json, sys, hashlib
from pathlib import Path
p = Path(sys.argv[1]); data = p.read_bytes(); r = json.loads(data)
def require(condition, label):
    if not condition: raise SystemExit('GHOST_V48A_EVIDENCE_REFUSED '+label)
expected = {'result':'PASSED_LOCAL_V47_APPLICATION_RUNTIME', 'scope':'FIXED_SYNTHETIC_LOCAL_GENESIS_AND_FIRST_BUY', 'production':'BLOCKED','release':'BLOCKED','version':'1','proofsGeneratedAndVerified':2,'finalizedCoordinatorTransactions':12,'tokensRaw':'3223654693883','principalLamports':'97000000','feeLamports':'3000000','creatorDue':'900000','platformDue':'2100000','browserWallet':'NOT_EXERCISED_EPHEMERAL_FIXTURE_SIGNERS','typescriptNativePlanGeneration':'NOT_EXERCISED_RUST_SDK_PLAN_USED','permanentLiquidityLock':'NOT_ESTABLISHED'}
for key,value in expected.items(): require(r.get(key)==value,key)
receipts=r.get('receipts',[])
steps=[(op,step) for op,last in [('genesis','bind'),('buy','settle')] for step in ['open','append-0','append-640','append-1280','seal',last]]
require(len(receipts)==12,'receipt-count')
require([(x.get('operation'),x.get('step')) for x in receipts]==steps,'receipt-order')
require(len({x.get('signature') for x in receipts})==12 and all(isinstance(x.get('signature'),str) and x['signature'] for x in receipts),'receipt-signatures')
require(all(type(x.get('slot')) is int and x['slot']>=0 for x in receipts),'receipt-slots')
require(all(a['slot']<=b['slot'] for a,b in zip(receipts,receipts[1:])),'slot-order')
log_bytes=p.with_name('application-runtime.log').read_bytes()
log=log_bytes.decode('utf-8')
require('GHOST_V47_PROGRAM_PINS_MATCHED count=5' in log,'program-pins')
require('GHOST_V47_REAL_GENESIS_PROOF_GENERATED' in log and 'GHOST_V47_REAL_TRANSITION_PROOF_GENERATED' in log,'proof-markers')
require('GHOST_V47_APPLICATION_RUNTIME_SETTLED version=1 tokens_raw=3223654693883 principal_lamports=97000000 fee_lamports=3000000 finalized_steps=12' in log,'settlement-marker')
require('1 test run: 1 passed' in log,'test-result')
for x in receipts: require('GHOST_V47_FINALIZED operation='+x['operation']+' step='+x['step']+' signature='+x['signature'] in log,'receipt-log')
print('GHOST_V48A_V47_EVIDENCE PASS sha256='+hashlib.sha256(data).hexdigest())
print('GHOST_V48A_V47_LOG_SHA256 '+hashlib.sha256(log_bytes).hexdigest())
PY
cd "$APP"
[[ -f web/src/native-v4/execution-wallet.ts && -f web/src/native-v4/v1.ts && -d node_modules ]] || { echo 'GHOST_V48A_REFUSED installed application files missing' >&2;exit 1; }
node -e 'if(Number(process.versions.node.split(".")[0])<24)throw Error("Use existing Node >=24")'
# Check the actual reviewed source, not a copied implementation.
sha256sum -c - <<'PINS'
a3d4dcba8af7ad5983145f36aa551503b8993f900ec0f0634514ad59ad9b97d6  web/src/native-v4/v1.ts
1b01f86297b79a944b3d675082032be3f01be8ba0fa936a97a28d735b192d776  shared/src/tx.ts
f37967838e7d7a082f29beb6a1f7fa87a9b67158bb4db4ceaa411ff4de1640ff  shared/src/signing.ts
71ea249b3e91483beb21c500850b3d00d6aed72fe34b1bb0cbb102084b18a85f  shared/src/ghost-v4/v1-review.mjs
998a6261815de41d94af4cb3f89f3ba6bfecac8fc023b3cce376c6385dd93f1b  server/src/ghost-v4-private/sdk.mjs
2a37ce72154db41c0a778719444c5ae7b7bf0dd72da72f55d362257ba6222eaa  web/src/native-v4/execution-wallet.ts
PINS
echo 'GHOST_V48A_WALLET_SOURCE_PINS PASS'
# No .env file is sourced; no actual wallet or RPC is accessed.
node --import tsx --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import {generateKeyPairSync, randomBytes, sign} from 'node:crypto';
import bs58 from 'bs58';
import {PublicKey,TransactionInstruction} from '@solana/web3.js';
import {getTransactionDecoder,getTransactionEncoder} from '@solana/kit';
import {compileLocalCoordinatorV1} from './web/src/native-v4/v1.ts';
import {approvePrivateV4Step} from './web/src/native-v4/execution-wallet.ts';
import {isValidSignature,withSignature} from './shared/src/signing.ts';
import {loadPinnedNativeSdk} from './server/src/ghost-v4-private/sdk.mjs';
// Ensure this test never sends an RPC request. The test packet is deliberately
// only an offline codec/signature fixture, not a valid on-chain operation.
globalThis.fetch=async()=>{throw Error('Network disabled for V48A test')};
await loadPinnedNativeSdk();
console.log('GHOST_V48A_SDK_IMPORTS PASS');
const key=()=>{const {publicKey,privateKey}=generateKeyPairSync('ed25519'); const raw=new Uint8Array(publicKey.export({format:'der',type:'spki'}).subarray(-32));return {address:bs58.encode(raw),raw,privateKey}};
const payer=key(),cosigner=key(),wrong=key();
const account={address:payer.address,publicKey:payer.raw,chains:['solana:localnet'],features:['solana:signTransaction']};
const lifetime={blockhash:bs58.encode(randomBytes(32)),lastValidBlockHeight:1n};
const compile=async suffix=>compileLocalCoordinatorV1({instruction:new TransactionInstruction({programId:new PublicKey('64vAjavmMNGzTnm4iQTupetDJun6WmVVubzDNWMw2zC2'),keys:[{pubkey:new PublicKey(cosigner.address),isSigner:true,isWritable:false}],data:Buffer.from('GHLPRFO4'+suffix)}),feePayer:payer.address,lifetime});
const packet=await compile('offline-only');
const enc=t=>new Uint8Array(getTransactionEncoder().encode(t));
const dec=w=>getTransactionDecoder().decode(w);
const sig=(tx,k)=>new Uint8Array(sign(null,tx.messageBytes,k.privateKey));
const otherSig=sig(packet.transaction,cosigner);
const tx=withSignature(packet.transaction,cosigner.address,otherSig);
const review={scope:'LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY',production:'BLOCKED',market:'OFFLINE_TEST_NOT_A_MARKET',checkpointId:'OFFLINE_TEST_NOT_A_CHECKPOINT',operation:'genesis',step:'open',messageSha256:packet.messageSha256,signer:payer.address,wire:enc(tx)};
let calls=0;
const wallet=(selected=account,versions=[1],mode='ok')=>({accounts:[selected],features:{'solana:signTransaction':{supportedTransactionVersions:versions,async signTransaction(input){calls++;assert.equal(input.chain,'solana:localnet');const original=dec(input.transaction);let result=original;if(mode==='changed-message'){const different=await compile('different-offline-message');result=withSignature(different.transaction,cosigner.address,sig(different.transaction,cosigner));}const signature=sig(result,mode==='wrong-signature'?wrong:payer);return [{signedTransaction:enc(withSignature(result,payer.address,signature))}];}}}});
const approve=(w=wallet(),a=account,r=review,confirm=async()=>true)=>approvePrivateV4Step({wallet:w,account:a,review:r,confirm});
const check=async(name,fn)=>{await fn();console.log('GHOST_V48A_WALLET '+name+' PASS')};
await check('exact-message-and-cosigner',async()=>{const returned=dec(await approve());assert.deepEqual(returned.messageBytes,tx.messageBytes);assert.deepEqual(returned.signatures[cosigner.address],otherSig);assert(await isValidSignature(returned,payer.address,returned.signatures[payer.address]));assert(await isValidSignature(returned,cosigner.address,returned.signatures[cosigner.address]));});
await check('cancel-before-wallet',async()=>{const n=calls;await assert.rejects(approve(wallet(),account,review,async()=>false),/cancelled/);assert.equal(calls,n);});
await check('wrong-chain-rejected',async()=>{const a={...account,chains:['solana:mainnet']};const n=calls;await assert.rejects(approve(wallet(a),a),/localnet/);assert.equal(calls,n);});
await check('missing-v1-rejected',async()=>{const n=calls;await assert.rejects(approve(wallet(account,[0,'legacy'])),/v1 support/);assert.equal(calls,n);});
await check('wrong-review-digest-rejected',async()=>{const n=calls;await assert.rejects(approve(wallet(),account,{...review,messageSha256:'0'.repeat(64)}),/exact message review/);assert.equal(calls,n);});
await check('altered-message-rejected',async()=>{await assert.rejects(approve(wallet(account,[1],'changed-message')),/wallet changed message/);});
await check('invalid-signature-rejected',async()=>{await assert.rejects(approve(wallet(account,[1],'wrong-signature')),/invalid Ed25519 signature/);});
await check('production-context-rejected',async()=>{const n=calls;await assert.rejects(approve(wallet(),account,{...review,production:'ENABLED'}),/Unapproved V4 wallet context/);assert.equal(calls,n);});
console.log('GHOST_V48A_WALLET_ADAPTER_TESTS 8/8');
JS
printf '%s\n' 'GHOST_V48A_OFFLINE_WALLET_PREFLIGHT_PASSED_LOCAL_ONLY' 'Browser extension: NOT_EXERCISED' 'TypeScript native movement plan: NOT_EXERCISED' 'Production: BLOCKED'
