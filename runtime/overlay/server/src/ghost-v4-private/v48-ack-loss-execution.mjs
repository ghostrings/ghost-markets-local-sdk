/** TEST-ONLY copy of pinned V4.6 execution driver. The only changes are
 * a one-shot acknowledgement discard, and a genesis-open restriction.
 * Never installed in place of execution.mjs. */
/** Connect an already prepared V4 proof candidate to actual local v1 wallet
 * execution. This is an in-process operator dependency, not an HTTP relay.
 * The private proof producer, SDK and checkpoint vault remain the sources of
 * the transaction. No generic caller-supplied packet or public RPC accepted. */
import {createPublicKey,verify} from 'node:crypto';
import {discardOneSendAcknowledgement} from './v48-ack-loss.mjs';
import {hex,same,reverse,fromLe} from '../../../shared/src/ghost-v4/abi.mjs';
import {requireMarket} from '../../../shared/src/ghost-v4/instructions.mjs';
import {reviewDigest,snapshotTransaction,verifyWalletReturn} from '../../../shared/src/ghost-v4/v1-review.mjs';
import {checkedPrepared,nextStep,COORDINATOR} from './execution-state.mjs';
import {accountDigests,equalDigests,openExecutionJournal} from './execution-journal.mjs';
import {assertDeployment,validateDeployment,localRpc,observe,lifetime,simulateSigned,finalizedWire,sha} from './local-rpc.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST private execution: '+m);};
const SPKI=Buffer.from('302a300506032b6570032100','hex');
/** Creates the real local driver for one encrypted prepared operation. The
 * supplied deployment manifest is reviewed out of band, not learned from RPC.
 * The signer callback is invoked once per required signer per requested step.
 * It must display the transaction and request explicit wallet approval. */
export async function openPrivateExecution({vault,pins,market,candidate,writer,feePayer,deployment,journalDirectory,signer}){
 const kit=await import('@solana/kit');const {PublicKey}=await import('@solana/web3.js');
 const {preparePrivatePublicationV1,preparePrivateSettlementV1,preparePrivateGenesisBindingV1,reopenFinalizedCheckpoint}=await import('./flow.mjs');
 const encodeAddress=b=>new PublicKey(b).toBase58(),decodeAddress=a=>new PublicKey(a).toBytes();
 const fault=discardOneSendAcknowledgement(localRpc()),rpc=fault.rpc,journal=openExecutionJournal(journalDirectory);need(typeof signer==='function','explicit wallet signer required');
 const stored=vault.restore(candidate.archive.id),p=checkedPrepared(stored,writer);need(candidate.scope==='LOCAL_PROVEN_NOT_SUBMITTED'&&candidate.archive.status==='PREPARED_NOT_FINALIZED'&&same(candidate.proof,p.proof)&&same(candidate.successor,p.after.raw),'candidate differs from encrypted archive');
 const rec=requireMarket(pins,market,p.prior.raw);requireMarket(pins,market,p.after.raw);
 const address=encodeAddress(market.market),target=encodeAddress(market.proof(p.spec,p.writer)),marketHex=hex(market.market),id=candidate.archive.id;
 need(encodeAddress(market.app)===COORDINATOR&&sha(p.after.raw)===id,'unexpected local market or checkpoint');
 need(!same(decodeAddress(feePayer),market.reserve),'reserve cannot be fee payer');
 const d=validateDeployment(deployment,{ring:encodeAddress(market.ring),encodeAddress,decodeAddress});
 const checkDeployment=(commitment='confirmed')=>assertDeployment(rpc,d,{encodeAddress,commitment});
 const snapshot=(commitment='confirmed',minSlot=0)=>observe(rpc,{market:address,target,commitment,minSlot});
 const verifySig=(who,message,signature)=>Promise.resolve(verify(null,Buffer.from(message),createPublicKey({key:Buffer.concat([SPKI,Buffer.from(decodeAddress(who))]),type:'spki',format:'der'}),Buffer.from(signature)));
 // The proof statement names the operation and tree; do not accept these from
 // an HTTP request, UI label, or a separately mutable quote.
 const field=i=>p.proof.subarray(256+i*32,288+i*32);const operations=['buy','sell','graduate','creator_claim','platform_claim'];
 const flags=p.spec.kind===0?[]:operations.filter((_,i)=>fromLe(field(4+i))===1n);
 need(p.spec.kind===0||flags.length===1,'invalid transition operation');const operation=p.spec.kind===0?'genesis':flags[0];
 need(operation==='genesis','fault-injection driver permits genesis only');
 const treeId=p.spec.kind===0?Number(fromLe(field(20))):operation==='graduate'?stored.checkpoint.base.treeId:Number(fromLe(field(46)));
 need(Number.isInteger(treeId)&&treeId>=0&&treeId<=65535,'invalid proof tree');
 async function reconcileLocked(j){
  const intent=j.pending();if(intent===null)return null;
  need(intent.market===marketHex&&intent.clusterGenesisHash===d.genesisHash&&intent.candidateId===id,'different pending operation; use its original candidate');
  await checkDeployment('finalized');const receipt=await finalizedWire(rpc,intent.signature,intent.wireSha256);
  if(receipt===null)return {state:'OUTCOME_UNKNOWN_DO_NOT_RESUBMIT',signature:intent.signature};
  if(!receipt.accepted)return {state:'FINALIZED_LOCAL_REJECTED_REVIEW_REQUIRED',signature:intent.signature,slot:receipt.slot};
  const observed=accountDigests(await snapshot('finalized',receipt.slot));
  if(!equalDigests(observed,intent.after))return {state:'FINALIZED_LOCAL_STATE_MISMATCH_REVIEW_REQUIRED',signature:intent.signature,slot:receipt.slot};
  const result={state:'FINALIZED_LOCAL_MATCHED',slot:receipt.slot,observed};j.finish(intent,result);
  return {...result,signature:intent.signature,step:intent.step};
 }
 async function reconcile(){return journal.withLock(marketHex,reconcileLocked);}
 async function advance(){return journal.withLock(marketHex,async j=>{
  // Reconciliation is a separate action; never build a replacement message
  // just because a previous send did not answer or its blockhash expired.
  const pending=j.pending();if(pending!==null)return {state:'RECONCILE_REQUIRED',signature:pending.signature};
  await checkDeployment();const observed=await snapshot();
  if(same(observed.market,p.after.raw)){
   const final=await snapshot('finalized');need(same(final.market,p.after.raw),'successor not finalized');
   const checkpoint=reopenFinalizedCheckpoint({vault,id,pins,market,observedAccount:{owner:market.app,executable:false,data:final.market}});
   // Keep private checkpoint openings in the operator process. Do not return
   // them in the public receipt. The caller can reopen from its own vault.
   need(checkpoint?.state?.version===p.after.version.toString(),'reopened checkpoint differs');
   return {state:'LOCAL_CHECKPOINT_REOPENED',checkpointId:id,version:p.after.version.toString()};
  }
  requireMarket(pins,market,observed.market);const step=nextStep(p,observed.market,observed.buffer),life=await lifetime(rpc);
  need(step.step==='open','fault-injection driver permits only first genesis open');
  const common={vault,pins,market,marketRecord:p.prior.raw,writer:p.writer,candidate,feePayer,lifetime:life};let packet;
  if(step.step==='bind')packet=await preparePrivateGenesisBindingV1({...common,payer:decodeAddress(feePayer),treeId,rootBe:reverse(field(31)),currentLeafCount:fromLe(field(32)),buffer:observed.buffer});
  else if(step.step==='settle')packet=await preparePrivateSettlementV1({...common,buffer:observed.buffer,operation,treeId});
  else packet=await preparePrivatePublicationV1({...common,existing:observed.buffer});
  need(packet.scope==='LOCAL_UNSIGNED_V1_PACKET'&&packet.operationTag===step.tag&&packet.checkpointId===id,'compiled step differs');
  // Actual compiler supplies the immutable v1 message. Each user or external
  // signer adds exactly its own signature, verified before the next request.
  let transaction=snapshotTransaction(packet.transaction);need(await reviewDigest(transaction)===packet.messageSha256&&packet.signers.every(s=>Object.hasOwn(transaction.signatures,s))&&Object.keys(transaction.signatures).length===packet.signers.length&&!packet.signers.includes(encodeAddress(market.reserve)),'unexpected required signer set');
  const review=Object.freeze({scope:'LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY',market:address,checkpointId:id,operation,step:step.step,version:rec.version.toString(),messageSha256:packet.messageSha256,feePayer,signers:Object.freeze([...packet.signers]),lastValidBlockHeight:life.lastValidBlockHeight.toString(),production:'BLOCKED'});
  for(const who of packet.signers){
   const original=snapshotTransaction(transaction);const wire=new Uint8Array(kit.getTransactionEncoder().encode(original));
   const returned=await signer(Object.freeze({...review,signer:who,wire}));
   need(returned instanceof Uint8Array&&returned.length<=4096,'invalid wallet return');
   transaction=await verifyWalletReturn(original,kit.getTransactionDecoder().decode(returned),who,verifySig);
  }
  const current=await snapshot();need(equalDigests(accountDigests(current),accountDigests(observed)),'market or proof buffer changed during signing');await checkDeployment();
  const height=await rpc('getBlockHeight',[{commitment:'confirmed'}]);need(Number.isSafeInteger(height)&&height>=0&&BigInt(height)<=life.lastValidBlockHeight,'signed message lifetime expired; nothing sent');
  const wireBytes=Buffer.from(kit.getTransactionEncoder().encode(transaction));need(wireBytes.length<=4096,'packet too large');const wire=wireBytes.toString('base64');
  const signature=kit.getSignatureFromTransaction(transaction);await simulateSigned(rpc,wire);
  const intent={schema:'GHOST_LOCAL_V4_EXECUTION_INTENT_1',market:marketHex,candidateId:id,clusterGenesisHash:d.genesisHash,step:step.step,signature,messageSha256:review.messageSha256,wireSha256:sha(wireBytes),submittedAt:Date.now(),before:accountDigests(observed),after:accountDigests({market:step.afterMarket,buffer:step.afterBuffer})};
  // Write and fsync BEFORE submission. A failed or uncertain send leaves the
  // pending record; neither this function nor reconciliation ever resends it.
  j.reserve(intent);
  try{const ack=await rpc('sendTransaction',[wire,{encoding:'base64',skipPreflight:false,preflightCommitment:'confirmed',maxRetries:0}]);need(ack===signature,'submission acknowledgement differs');}catch{return {state:'OUTCOME_UNKNOWN_DO_NOT_RESUBMIT',signature};}
  return {state:'SUBMITTED_NOT_FINALIZED',signature,step:step.step,checkpointId:id};
 });}
 return Object.freeze({advance,reconcile,operation,checkpointId:id,scope:'LOCAL_SYNTHETIC_ONLY',faultState:fault.state});
}

