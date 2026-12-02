import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {bytes,hex,cat,le,reverse,zero,same,reserveRecord,genesisRecord,transitionStatement,ZERO_KEY_HEX} from '../../shared/src/ghost-v4/abi.mjs';
import {accountDigests,openExecutionJournal} from '../../server/src/ghost-v4-private/execution-journal.mjs';
import {COORDINATOR,checkedPrepared,nextStep} from '../../server/src/ghost-v4-private/execution-state.mjs';
import {sha} from '../../server/src/ghost-v4-private/local-rpc.mjs';
import {recoverySteps,inspectPendingRecovery,recoverLocalV48Intent} from '../../server/src/ghost-v4-private/v48-recovery.mjs';
// Synthetic ABI fixtures, NOT real cryptographic proofs or live ledger results.
const k=n=>new Uint8Array(32).fill(n),be=n=>reverse(le(BigInt(n),32)),scalar=n=>le(BigInt(n),32);
const identity=[k(0xd6),k(0x4b),k(3),k(4),k(5),k(6),k(7),k(8),k(9)],roles=[{owner:k(10),nullifier:bytes(ZERO_KEY_HEX,32)},{owner:k(11),nullifier:be(23)},{owner:k(12),nullifier:be(24)}];
const pins={domain:identity[0],genesisVkHash:identity[6],transitionVkHash:identity[7]};
const market={app:identity[1],market:identity[2],mint:identity[3],pool:identity[4],protocol:identity[5],ring:identity[8],reserve:roles[0].owner,proof:(spec,writer)=>spec.kind===0?k(60):k(61)};
const reserved=reserveRecord({identity,roles,feeBps:300});
function putRole(w,i,r){w[i]=cat(r.owner.subarray(0,16),zero(16));w[i+1]=cat(r.owner.subarray(16),zero(16));w[i+2]=reverse(r.nullifier);}
function putIds(w,i){identity.forEach((v,j)=>{w[i+2*j]=cat(v.subarray(0,16),zero(16));w[i+2*j+1]=cat(v.subarray(16),zero(16));});}
const wire=w=>cat(new Uint8Array(256).fill(1),...w);
const g=Array.from({length:34},()=>zero(32));g[0]=scalar(4);g[1]=scalar(300);putIds(g,2);g[20]=scalar(9);roles.forEach((r,i)=>putRole(g,21+i*3,r));g[30]=scalar(11);g[31]=scalar(100);g[32]=scalar(3);g[33]=scalar(44);
const gp=wire(g),pending=genesisRecord(reserved,gp,{treeId:9,rootBe:be(100),currentLeafCount:3n});
const t=Array.from({length:52},()=>zero(32));t[0]=scalar(4);t[1]=scalar(300);t[2]=scalar(4);t[3]=scalar(300);t[4]=scalar(1);t[9]=scalar(11);t[11]=scalar(21);t[12]=scalar(22);t[13]=scalar(33);t[14]=scalar(2);t[15]=scalar(3);roles.forEach((r,i)=>putRole(t,[16,22,25][i],r));putRole(t,19,{owner:k(13),nullifier:be(25)});putIds(t,28);t[46]=scalar(9);t[48]=scalar(1);t[49]=scalar(44);t[50]=scalar(60);t[51]=scalar(80);
const tp=wire(t),active=transitionStatement(pending,tp,{operation:'buy',frame:{ring:identity[8],privateTxHash:be(33),outputTreeId:9}}).successor;
const saved=(before,after,proof)=>({scope:'SEEDED_LOCAL_TEST_ONLY',status:'PREPARED_NOT_FINALIZED',priorRecord:hex(before),successorRecord:hex(after),proofHex:hex(proof),proofSha256:sha(proof)});
const gen=saved(reserved,pending,gp),buy=saved(pending,active,tp);
const plan=()=>recoverySteps(buy,pins,market,sha(active));
test('genesis recovery reconstructs six exact steps and derives creator publisher',()=>{const p=recoverySteps(gen,pins,market,sha(pending));assert.equal(p.operation,'genesis');assert.deepEqual(p.steps.map(s=>s.step),['open','append-0','append-640','append-1280','seal','bind']);assert.equal(p.steps[0].before.market,sha(reserved));assert.equal(p.steps[5].after.market,sha(pending));});
test('buy recovery derives writer from proof and reconstructs first buy',()=>{const p=plan();assert.equal(p.operation,'buy');assert.deepEqual(p.steps.map(s=>s.step),['open','append-0','append-640','append-1280','seal','settle']);const prepared=checkedPrepared(buy,k(13)),s=nextStep(prepared,pending,null);assert.deepEqual(p.steps[0].after,accountDigests({market:pending,buffer:s.afterBuffer}));assert.equal(p.steps[5].after.market,sha(active));});
test('wrong archive identifier or proof hash fails closed',()=>{assert.throws(()=>recoverySteps(buy,pins,market,sha(pending)));assert.throws(()=>recoverySteps({...buy,proofSha256:'0'.repeat(64)},pins,market,sha(active)));});
test('changed successor, market identity or scope rejected',()=>{assert.throws(()=>recoverySteps({...buy,scope:'PRODUCTION'},pins,market,sha(active)));assert.throws(()=>recoverySteps({...buy,successorRecord:hex(pending)},pins,market,sha(pending)));assert.throws(()=>recoverySteps(buy,pins,{...market,market:k(42)},sha(active)));});
const code=Buffer.from([127,69,76,70,42]),signed=Buffer.from([4,8,2]),sig='2'.repeat(88),cluster='3'.repeat(44);
const account=(data,owner=COORDINATOR,executable=false)=>({data:[Buffer.from(data).toString('base64'),'base64'],owner,executable,lamports:100});
const deployment={genesisHash:cluster,programs:[{address:'program',byteLength:code.length,sha256:sha(code)}]};
function fixture({result='matched'}={}){
 const p=plan(),s=p.steps[0],b=nextStep(checkedPrepared(buy,k(13)),pending,null).afterBuffer;
 const intent={schema:'GHOST_LOCAL_V4_EXECUTION_INTENT_1',market:hex(market.market),candidateId:sha(active),clusterGenesisHash:cluster,step:s.step,signature:sig,messageSha256:'2'.repeat(64),wireSha256:sha(signed),submittedAt:1,before:s.before,after:s.after};
 const calls=[],writes=[];const rpc=async(method,params)=>{calls.push([method,params]);switch(method){case 'getGenesisHash':return result==='wrong-chain'?'other':cluster;case 'getAccountInfo':return {context:{slot:7},value:account(result==='wrong-code'?Buffer.from([127,69,76,70,43]):code,'BPFLoader2111111111111111111111111111111111',true)};case 'getTransaction':if(result==='missing')return null;if(result==='offline')throw Error('offline');return {slot:7,transaction:[(result==='wrong-wire'?Buffer.from([9]):signed).toString('base64'),'base64'],meta:{err:result==='rejected'?{InstructionError:[0,'InvalidInstructionData']}:null}};case 'getMultipleAccounts':return {context:{slot:result==='stale'?6:7},value:[account(pending),result==='mismatch'?null:account(b)]};default:assert.fail('unexpected recovery method '+method);}};
 return {args:{intent,plan:p,rpc,marketAddress:'m',targetAddress:'p',deployment,encodeAddress:hex,finish:(...a)=>writes.push(a)},calls,writes};
}
test('unknown receipt remains unresolved; never attempts account change or resend',async()=>{const f=fixture({result:'missing'}),r=await inspectPendingRecovery({...f.args,commitReceipt:true});assert.equal(r.state,'OUTCOME_UNKNOWN_DO_NOT_RESUBMIT');assert.equal(r.resubmit,false);assert.equal(f.writes.length,0);assert.ok(!f.calls.some(c=>c[0]==='getMultipleAccounts'));});
test('finalized exact wire and current account hashes can be inspected without recording',async()=>{const f=fixture(),r=await inspectPendingRecovery(f.args);assert.equal(r.state,'FINALIZED_LOCAL_MATCHED_NOT_RECORDED');assert.equal(r.slot,7);assert.equal(f.writes.length,0);assert.deepEqual(f.calls.filter(c=>c[0]==='getMultipleAccounts')[0][1][1],{encoding:'base64',commitment:'finalized',minContextSlot:7});});
test('explicit reconciliation records only a fully matched receipt',async()=>{const f=fixture(),r=await inspectPendingRecovery({...f.args,commitReceipt:true});assert.equal(r.state,'FINALIZED_LOCAL_MATCHED_RECORDED');assert.equal(f.writes.length,1);assert.deepEqual(f.writes[0],[f.args.intent,{state:'FINALIZED_LOCAL_MATCHED',slot:7,observed:f.args.intent.after}]);});
test('rejected transaction and unexpected state remain unresolved',async()=>{for(const [result,state] of [['rejected','FINALIZED_LOCAL_REJECTED_REVIEW_REQUIRED'],['mismatch','FINALIZED_LOCAL_STATE_MISMATCH_REVIEW_REQUIRED']]){const f=fixture({result});assert.equal((await inspectPendingRecovery({...f.args,commitReceipt:true})).state,state);assert.equal(f.writes.length,0);}});
test('wrong chain, program, transaction bytes, stale snapshot and unavailable RPC refuse',async()=>{for(const result of ['wrong-chain','wrong-code','wrong-wire','stale','offline']){const f=fixture({result});await assert.rejects(inspectPendingRecovery({...f.args,commitReceipt:true}));assert.equal(f.writes.length,0);}});
test('changed intent before/after hashes and wrong cluster refused before network',async()=>{for(const update of [{clusterGenesisHash:'4'.repeat(44)},{before:{market:'0'.repeat(64),buffer:null}},{after:{market:'0'.repeat(64),buffer:null}},{step:'settle'}]){const f=fixture();Object.assign(f.args.intent,update);await assert.rejects(inspectPendingRecovery(f.args));assert.equal(f.calls.length,0);}});
test('no pending intent is not proof of settlement and makes no network requests',async()=>{const f=fixture(),r=await inspectPendingRecovery({...f.args,intent:null});assert.equal(r.state,'NO_PENDING_INTENT');assert.equal(f.calls.length,0);});
test('actual durable journal can close an interrupted intent without submitting',async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ghost-recovery-'));try{const f=fixture(),m=f.args.intent.market;await openExecutionJournal(dir).withLock(m,j=>j.reserve(f.args.intent));const j=openExecutionJournal(dir);await j.withLock(m,async x=>{assert.equal((await inspectPendingRecovery({...f.args,intent:x.pending(),commitReceipt:true,finish:x.finish})).state,'FINALIZED_LOCAL_MATCHED_RECORDED');assert.equal(x.pending(),null);});assert.ok(fs.existsSync(path.join(dir,'receipt-'+sig+'.json')));}finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('production scope rejected before SDK imports',async()=>{await assert.rejects(recoverLocalV48Intent({deployment:{scope:'PRODUCTION'}}),/local checkpoint/);});
