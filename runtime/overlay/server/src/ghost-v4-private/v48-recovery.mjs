/** Restart-time reconciliation for the fixed local V4 fixture. No wallet,
 * no proof generation, no send, no replacement transaction. Uses the original
 * durable journal and encrypted checkpoint rather than browser memory. */
import {bytes,hex,same,cat,reverse,fromLe,decodeRecord,genesisRecord,transitionStatement} from '../../../shared/src/ghost-v4/abi.mjs';
import {requireMarket} from '../../../shared/src/ghost-v4/instructions.mjs';
import {checkedPrepared,nextStep,STEP_LIMIT,COORDINATOR} from './execution-state.mjs';
import {accountDigests,equalDigests,openExecutionJournal} from './execution-journal.mjs';
import {validateDeployment,assertDeployment,observe,finalizedWire,localRpc,sha} from './local-rpc.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 recovery: '+m);};
const scope='LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY';
const report=(state,extra={})=>Object.freeze({state,...extra,resubmit:false,production:'BLOCKED'});
// Reconstruct each allowed before/after digest from the authenticated archive.
// This also rejects an intent whose step or publisher was modified on disk.
export function recoverySteps(saved,pins,market,id){
 const prior=requireMarket(pins,market,bytes(saved.priorRecord,600));
 const after=requireMarket(pins,market,bytes(saved.successorRecord,600));
 need(saved.scope==='SEEDED_LOCAL_TEST_ONLY'&&saved.status==='PREPARED_NOT_FINALIZED'&&sha(after.raw)===id,'wrong encrypted checkpoint');
 need(prior.version===0n&&prior.feeBps===300&&['reserved','pending'].includes(prior.state),'only fixed local genesis and first buy');
 const proof=bytes(saved.proofHex,prior.state==='reserved'?1344:1920);
 need(sha(proof)===saved.proofSha256,'proof digest differs');
 const word=i=>proof.subarray(256+i*32,288+i*32);
 let writer,successor,operation;
 if(prior.state==='reserved'){
  writer=prior.roles[1].owner;operation='genesis';
  successor=genesisRecord(prior.raw,proof,{treeId:Number(fromLe(word(20))),rootBe:reverse(word(31)),currentLeafCount:fromLe(word(32))});
 }else{
  const t=transitionStatement(prior.raw,proof,{operation:'buy',frame:{ring:market.ring,privateTxHash:reverse(word(13)),outputTreeId:Number(fromLe(word(46)))}});
  need(t.nativeInputCount===2&&t.nativeOutputCount===3,'not fixed first-buy shape');
  writer=t.actor;successor=t.successor;operation='buy';
 }
 need(same(successor,after.raw),'checkpoint successor differs from statement');
 const p=checkedPrepared(saved,writer),steps=[];let buffer=null;
 for(let i=0;i<STEP_LIMIT;i++){
  const s=nextStep(p,p.prior.raw,buffer);
  steps.push(Object.freeze({step:s.step,before:accountDigests({market:s.beforeMarket,buffer:s.beforeBuffer}),after:accountDigests({market:s.afterMarket,buffer:s.afterBuffer})}));
  buffer=s.afterBuffer;
 }
 return {steps,operation,target:market.proof(p.spec,writer)};
}
// Pure recovery core; injectable read transport only for tests. The production
// entry below constructs its own fixed local transport and authenticates pins.
export async function inspectPendingRecovery({intent,plan,rpc,marketAddress,targetAddress,deployment,encodeAddress,commitReceipt=false,finish}){
 if(intent===null)return report('NO_PENDING_INTENT');
 const common={signature:intent.signature,step:intent.step,operation:plan.operation};
 need(intent.clusterGenesisHash===deployment.genesisHash,'intent belongs to a different ledger');
 const step=plan.steps.find(x=>x.step===intent.step);
 need(step&&equalDigests(step.before,intent.before)&&equalDigests(step.after,intent.after),'intent account digests differ from prepared operation');
 // Deployment and exact wire checks must fail closed; an RPC failure is not
 // evidence of rejection, expiration or non-submission.
 await assertDeployment(rpc,deployment,{encodeAddress,commitment:'finalized'});
 const receipt=await finalizedWire(rpc,intent.signature,intent.wireSha256);
 if(receipt===null)return report('OUTCOME_UNKNOWN_DO_NOT_RESUBMIT',common);
 if(!receipt.accepted)return report('FINALIZED_LOCAL_REJECTED_REVIEW_REQUIRED',{...common,slot:receipt.slot});
 const observed=accountDigests(await observe(rpc,{market:marketAddress,target:targetAddress,commitment:'finalized',minSlot:receipt.slot}));
 if(!equalDigests(observed,intent.after))return report('FINALIZED_LOCAL_STATE_MISMATCH_REVIEW_REQUIRED',{...common,slot:receipt.slot});
 // Verify the same local deployment again after account reads. No mutation
 // except the optional existing journal finish, under its exclusive lock.
 await assertDeployment(rpc,deployment,{encodeAddress,commitment:'finalized'});
 if(commitReceipt){need(typeof finish==='function','missing journal reconciliation capability');finish(intent,{state:'FINALIZED_LOCAL_MATCHED',slot:receipt.slot,observed});}
 return report(commitReceipt?'FINALIZED_LOCAL_MATCHED_RECORDED':'FINALIZED_LOCAL_MATCHED_NOT_RECORDED',{...common,slot:receipt.slot});
}
export async function recoverLocalV48Intent({vault,pins,market,candidateId,deployment,journalDirectory,recordFinalized=false}){
 need(deployment?.scope===scope&&typeof candidateId==='string'&&/^[a-f0-9]{64}$/.test(candidateId),'reviewed local checkpoint and deployment required');
 need(typeof recordFinalized==='boolean','explicit reconciliation mode required');
 const {PublicKey}=await import('@solana/web3.js');
 const encodeAddress=b=>new PublicKey(b).toBase58(),decodeAddress=a=>new PublicKey(a).toBytes();
 need(encodeAddress(market.app)===COORDINATOR,'local coordinator only');
 const d=validateDeployment(deployment,{ring:encodeAddress(market.ring),encodeAddress,decodeAddress});
 const saved=vault.restore(candidateId),plan=recoverySteps(saved,pins,market,candidateId),marketHex=hex(market.market);
 const journal=openExecutionJournal(journalDirectory),read=localRpc();
 const permitted=new Set(['getGenesisHash','getAccountInfo','getMultipleAccounts','getTransaction']);
 const rpc=(method,params)=>{need(permitted.has(method),'recovery RPC is read-only');return read(method,params);};
 let entered=false;
 try{return await journal.withLock(marketHex,async j=>{
  entered=true;
  const intent=j.pending();
  if(intent!==null)need(intent.market===marketHex&&intent.candidateId===candidateId,'different pending operation; original checkpoint required');
  return inspectPendingRecovery({intent,plan,rpc,marketAddress:encodeAddress(market.market),targetAddress:encodeAddress(plan.target),deployment:d,encodeAddress,commitReceipt:recordFinalized,finish:j.finish});
 });}catch(e){if(!entered&&e?.code==='EEXIST')return report('JOURNAL_LOCKED_REVIEW_REQUIRED');throw e;}
}
