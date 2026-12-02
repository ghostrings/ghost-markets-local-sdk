/** Private continuation of the actual SDK funding callback. SDK-generated
 * role keys never leave this process. Browser wallet signs only the fixed
 * coordinator fee-payer messages. No public deployment or generic relay. */
import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {PublicKey} from '@solana/web3.js';
import {getTransactionDecoder,getTransactionEncoder,address} from '@solana/kit';
import {LocalKeys} from '@heliuslabs/spr/client';
import {NullifierKey} from '@heliuslabs/spr/keypair';
import * as rings from '@heliuslabs/zolana-custom-rings';
import {AssetRegistry} from '@heliuslabs/spr/transaction';
import {createBrowserWalletGate} from './browser-wallet-gate-v48.mjs';
import {awaitFixedBuyIntent} from './browser-buy-intent-v48.mjs';
import {interruptUncertainGenesisOpen} from '../../server/src/ghost-v4-private/v48-uncertain-sender.mjs';
import {bindFundedLifecycle} from '../../server/src/ghost-v4-private/v48-sdk-lifecycle-bindings.mjs';
import {openLocalProofWorker} from '../../server/src/ghost-v4-private/worker-v47-fix9.mjs';
import {initializeCheckpointVault} from '../../server/src/ghost-v4-private/checkpoints.mjs';
import {proveApplicationGenesis,proveApplicationMovement} from '../../server/src/ghost-v4-private/flow.mjs';
import {composeMovement} from '../../server/src/ghost-v4-private/compose.mjs';
import {withLocalReserveHolder} from '../../server/src/ghost-v4-private/v48-custody.mjs';
import {loadPinnedNativeSdk} from '../../server/src/ghost-v4-private/sdk.mjs';
import {FIXED_SCOPE,FIXED_ACTION,checkFixedPlan} from '../../server/src/ghost-v4-private/v48-local-plan.mjs';
import {checkFixturePlanOutput} from '../../server/src/ghost-v4-private/v48-live-fixture-plan.mjs';
import {saveRestartSession} from '../../server/src/ghost-v4-private/v48-restart-session.mjs';
import {recoverInFreshProcess} from '../../server/src/ghost-v4-private/v48-restart-process.mjs';
import {openPrivateExecution} from '../../server/src/ghost-v4-private/execution.mjs';
import {localRpc,assertDeployment,validateDeployment,sha} from '../../server/src/ghost-v4-private/local-rpc.mjs';
import {COORDINATOR} from '../../server/src/ghost-v4-private/execution-state.mjs';
import {approvePrivateV4Step} from '../../web/src/native-v4/execution-wallet.ts';
import {withSignature} from '../../shared/src/signing.ts';
import {messageBytesOf} from '../../shared/src/tx.ts';
import {bytes,hex,same,decodeRecord} from '../../shared/src/ghost-v4/abi.mjs';
import {requireMarket} from '../../shared/src/ghost-v4/instructions.mjs';
import {normalizePlan,normalizeSelected} from '../../shared/src/ghost-v4/proof-request.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 SDK lifecycle: '+m);};
const encode=b=>new PublicKey(b).toBase58(),decode=a=>new PublicKey(a).toBytes();
const tags={open:'GHLPRFO4','append-0':'GHLPRFA4','append-640':'GHLPRFA4','append-1280':'GHLPRFA4',seal:'GHLPRFS4',bind:'GHLINIT4',settle:'GHPUBL4!'};
const STEPS=['open','append-0','append-640','append-1280','seal'];
export async function runSdkOwnedSettlement({fixture,base,quote,traderInput,membership,clients,report,pins,deployment,tree,treeId,mint,ring,assetId,payer,root,runtime}){
 let phase='bootstrap',step='binding';
 try{
 need(process.env.ZOLANA_RING_SURFPOOL_FIXTURE==='1'&&process.env.ZOLANA_LOCALNET_URL==='http://127.0.0.1:23899'&&deployment?.scope===FIXED_SCOPE&&payer===process.env.GHOST_V48_EXTENSION_PAYER,'isolated local browser fixture required');
 const {market,raw:reserved,roles,owners,baseOpening,traderOpening,genesisMembership}=bindFundedLifecycle({fixture,base,quote,traderInput,membership,clients,report,tree,treeId,mint,ring,payer,encodeAddress:encode,decodeAddress:decode});
 const [creator,platform,trader]=owners;
 const browserGate=await createBrowserWalletGate(process.env.GHOST_V48_BROWSER_GATE,payer);
 need(typeof assetId==='string'&&/^[1-9][0-9]{0,19}$/.test(assetId)&&BigInt(assetId)>1n&&BigInt(assetId)<2n**64n,'trusted local mint asset ID required');
 const assets=new AssetRegistry([[BigInt(assetId),mint]]);
 const rpc=localRpc(),d=validateDeployment(deployment,{ring,encodeAddress:encode,decodeAddress:decode});
 const live=async raw=>{await assertDeployment(rpc,d,{encodeAddress:encode,commitment:'finalized'});const r=await rpc('getAccountInfo',[encode(market.market),{encoding:'base64',commitment:'finalized'}]);need(r?.value?.owner===COORDINATOR&&r.value.executable===false&&r.value.data?.[1]==='base64'&&r.value.data[0]===Buffer.from(raw).toString('base64'),'current finalized market differs');};
 await live(reserved);console.error('GHOST_V48_SAME_SDK_CUSTODY_BOUND PASS');
 const privateRoot=fs.mkdtempSync(path.join(root,'application-runtime.')),keyDir=fs.mkdtempSync(path.join(root,'application-keys.')),checkpointDir=path.join(privateRoot,'checkpoints'),journalDirectory=path.join(privateRoot,'journal');
 fs.mkdirSync(checkpointDir,{mode:0o700});fs.mkdirSync(journalDirectory,{mode:0o700});
 const vault=initializeCheckpointVault(checkpointDir,keyDir),worker=openLocalProofWorker(runtime);
 saveRestartSession({root,stateDirectory:privateRoot,keyDirectory:keyDir,pins,mint,deployment});
 console.error('GHOST_V48_RESTART_SESSION_SAVED_LOCAL_ONLY');
 const holders=new Map([[creator,roles.creator],[platform,roles.platform],[trader,roles.trader]]);
 const accounts=new Map([payer,...owners].map(a=>[a,{address:a,publicKey:decode(a),chains:['solana:localnet'],features:['solana:signTransaction']}]));
 async function signer(review){
  const cosigners=phase==='genesis'?(step==='bind'?[creator,platform]:[creator]):[trader];
  need(review.operation===phase&&review.step===step&&review.market===encode(market.market)&&review.feePayer===payer&&review.production==='BLOCKED'&&review.signers[0]===payer&&review.signers.length===cosigners.length+1&&cosigners.every(a=>review.signers.includes(a))&&review.signers.includes(review.signer),'unexpected local signer set');
  const account=accounts.get(review.signer);need(account,'unknown local signer');
  const wallet={accounts:[account],features:{'solana:signTransaction':{supportedTransactionVersions:[1],async signTransaction(input){
   need(input.account===account&&input.chain==='solana:localnet','wrong signer chain');
   const t=getTransactionDecoder().decode(input.transaction),message=messageBytesOf(t);need(sha(message)===review.messageSha256,'review message digest differs');
   if(review.signer===payer)return [{signedTransaction:await browserGate.sign(review,tags[step],input.transaction)}];
   const holder=holders.get(review.signer);need(holder?.shieldedAddress().solanaAddress()===review.signer,'SDK cosigner identity differs');
   const signature=await holder.sign(message);need(signature instanceof Uint8Array&&signature.length===64,'SDK signature width differs');
   return [{signedTransaction:new Uint8Array(getTransactionEncoder().encode(withSignature(t,address(review.signer),signature)))}];
  }}}};
  return approvePrivateV4Step({wallet,account,review,confirm:async(r,decoded)=>{const tag=new TextDecoder().decode(decoded.instructions[0]?.data?.subarray(0,8));return r.operation===phase&&r.step===step&&decoded.version===1&&decoded.feePayer===payer&&decoded.instructions.length===1&&decoded.instructions[0].programAddress===COORDINATOR&&tag===tags[step]&&(r.signer===payer||browserGate.requireReviewedCosigner(r,tag));}});
 }
 const common={vault,pins,market,feePayer:payer,deployment,journalDirectory,signer},receipts=[];let liveRecoveryReads=0,interruptedSenderMatches=0;
 async function run(candidate,writer,last){
  let driver=await openPrivateExecution({...common,candidate,writer:decode(writer)});need(driver.operation===phase,'driver operation mismatch');
  for(const name of [...STEPS,last]){
   step=name;const interrupt=phase==='genesis'&&name==='open';
   const sent=interrupt?await interruptUncertainGenesisOpen({root,candidateId:candidate.archive.id,payer,writer,signer}):await driver.advance();
   if(interrupt){need(sent.state==='OUTCOME_UNKNOWN_DO_NOT_RESUBMIT','missing deliberately lost acknowledgement');console.error('GHOST_V48_GENESIS_SENDER_TERMINATED_AFTER_SEND');console.error('GHOST_V48_LOST_ACK_OUTCOME_UNKNOWN PASS');}
   need(['SUBMITTED_NOT_FINALIZED','OUTCOME_UNKNOWN_DO_NOT_RESUBMIT'].includes(sent.state)&&typeof sent.signature==='string','step did not submit once');
   driver=null;const deadline=Date.now()+90_000;let finalized;
   do{finalized=await recoverInFreshProcess({root,candidateId:candidate.archive.id,recordFinalized:true});if(finalized?.state==='OUTCOME_UNKNOWN_DO_NOT_RESUBMIT')await delay(400);else break;}while(Date.now()<deadline);
   need(finalized?.state==='FINALIZED_LOCAL_MATCHED_RECORDED'&&finalized.step===name&&finalized.signature===sent.signature,'recovery receipt not matched');
   if(interrupt){interruptedSenderMatches++;console.error('GHOST_V48_INTERRUPTED_SENDER_RECOVERED PASS');console.error('GHOST_V48_LOST_ACK_FINALIZED_MATCH PASS');}
   liveRecoveryReads++;console.error('GHOST_V48_LIVE_JOURNAL_REOPEN_MATCHED count='+liveRecoveryReads);console.error('GHOST_V48_INDEPENDENT_RECOVERY_WORKER_MATCHED count='+liveRecoveryReads);
   driver=await openPrivateExecution({...common,candidate,writer:decode(writer)});
   receipts.push({operation:phase,step:name,signature:sent.signature,slot:finalized.slot});console.error(`GHOST_V47_FINALIZED operation=${phase} step=${name} signature=${sent.signature}`);
  }
  step='reopen';const opened=await driver.advance();need(opened.state==='LOCAL_CHECKPOINT_REOPENED'&&opened.checkpointId===candidate.archive.id,'finalized checkpoint not reopened');return vault.restore(opened.checkpointId);
 }
 phase='genesis';step='proof';const genesis=await proveApplicationGenesis({worker,vault,pins,market,marketRecord:reserved,base:baseOpening,membership:genesisMembership,writer:decode(creator)});
 console.error('GHOST_V47_REAL_GENESIS_PROOF_GENERATED');const bound=await run(genesis,creator,'bind');
 phase='buy';step='explicit-buy-intent';await awaitFixedBuyIntent(process.env.GHOST_V48_BROWSER_GATE,payer,encode(market.market));
 step='typescript-plan-and-proof';const raw=bytes(bound.successorRecord,600),checkpoint=bound.checkpoint,record=requireMarket(pins,market,raw);await live(raw);
 const sdk=await loadPinnedNativeSdk(),ringClient=clients.movement;
 need(ringClient.proofDataSource==='client'&&checkpoint.base.anchor===base.anchor&&checkpoint.base.treeId===treeId,'genesis checkpoint not bound to funded reserve');
 const {candidate,plan}=await withLocalReserveHolder({core:{LocalKeys,NullifierKey},ring:rings,record,market,reserveAddress:fixture.reserveAddress,reserveViewingKey:fixture.reserveViewingKey,proofService:ringClient.proofService,decodeAddress:decode},async reserveKeys=>{
  const composed=await composeMovement({worker,pins,market,marketRecord:raw,checkpoint,action:FIXED_ACTION,reserveKeys,traderAddress:fixture.traderAddress,traderInput,traderNullifierKey:fixture.traderNullifierKey,creatorAddress:fixture.creatorAddress,platformAddress:fixture.platformAddress,assets,feePayer:payer,treeId,sdk,decodeAddress:decode,encodeAddress:encode});let plan=null;
  const transfer=Object.freeze({async planForProgram(client,context){need(plan===null,'unexpected second plan');const actual=await composed.transfer.planForProgram(client,context);plan=normalizePlan(actual,{ring:market.ring,decodeAddress:decode});checkFixedPlan({preview:composed.preview,plan,selected:composed.selected.map(x=>normalizeSelected(x,{ring:market.ring,decodeAddress:decode})),treeId});console.error('GHOST_V48_ACTUAL_TYPESCRIPT_PLAN PASS');return actual;},withProgram(commitment){need(plan!==null,'plan required');return composed.transfer.withProgram(commitment);}});
  const candidate=await proveApplicationMovement({worker,vault,pins,market,marketRecord:raw,checkpoint,trader:composed.trader,action:FIXED_ACTION,selected:composed.selected,transfer,ringClient,writer:decode(trader)});
  need(plan!==null&&candidate.scope==='LOCAL_PROVEN_NOT_SUBMITTED'&&candidate.archive?.status==='PREPARED_NOT_FINALIZED','missing real native/application proof');checkFixturePlanOutput(plan,vault.restore(candidate.archive.id).checkpoint,treeId);await live(raw);console.error('GHOST_V48_ACTUAL_TYPESCRIPT_NATIVE_PROOF PASS');return {candidate,plan};
 });
 console.error('GHOST_V47_REAL_TRANSITION_PROOF_GENERATED');const final=await run(candidate,trader,'settle'),state=final.checkpoint.state;await live(bytes(final.successorRecord,600));
 need(state.version==='1'&&state.quote==='97000000'&&state.creatorDue==='900000'&&state.platformDue==='2100000'&&state.base==='996776345306117','recovered final economics differ');
 need(interruptedSenderMatches===1&&liveRecoveryReads===12&&receipts.length===12&&new Set(receipts.map(r=>r.signature)).size===12,'incomplete finalized/recovered steps');
 const finalRecord=decodeRecord(bytes(final.successorRecord,600)),browserReviews=browserGate.assertComplete();
 const result={result:'PASSED_LOCAL_V48_SDK_OWNED_LIFECYCLE',scope:'FIXED_SYNTHETIC_LOCAL_GENESIS_AND_FIRST_BUY',proofsGeneratedAndVerified:2,finalizedCoordinatorTransactions:12,version:'1',tokensRaw:'3223654693883',principalLamports:'97000000',feeLamports:'3000000',creatorDue:state.creatorDue,platformDue:state.platformDue,head:hex(finalRecord.head),receipts,typescriptNativePlanGeneration:'EXERCISED_PINNED_TYPESCRIPT_SDK',nativePlannerProof:'EXERCISED_PINNED_TYPESCRIPT_SDK',fundingEnrollment:'EXERCISED_PINNED_TYPESCRIPT_SDK',fundingMarket:encode(market.market),fundingMint:mint,fundingRing:ring,fundingOwners:owners,fundingAnchors:[base.anchor,quote.anchor],privateRoleKeys:'NOT_EXPORTED',liveRecoveryReads,independentRecoveryReads:liveRecoveryReads,interruptedBrowserRecovery:'GENESIS_SENDER_ACK_DISCARDED_SIGKILL_RECOVERED',uncertainSendRecovery:'DISCARDED_LOCAL_ACK_FINALIZED_EXACT_WIRE_NO_RESUBMIT',interruptedSenderMatches,legacyEmberButtons:'UNCHANGED',browserWallet:'EXERCISED_LOCAL_V1_FEE_PAYER',browserWalletSignatures:browserReviews,explicitCreateAndBuy:true,executionPayer:payer,browserReview:'EXPLICIT_LOCAL_V1_WALLET_SIGNATURES',browserReviews,permanentLiquidityLock:'NOT_ESTABLISHED',production:'BLOCKED',release:'BLOCKED'};
 // Only synthetic openings travel over the private pipe to the independent
 // Rust commitment checker. They are never persisted in the public report.
 return {result,verification:{baseOpening,traderOpening,outputs:plan.outputs}};
 }catch(e){console.error(`GHOST_V48_SDK_LIFECYCLE_STOPPED phase=${phase} step=${step}; preserve evidence; no automatic retry`);throw e;}
}
