/** Private, one-shot synthetic SDK funding orchestration. The local bootstrap
 * supplies the reviewed registry service and the funder's signing capability.
 * Nothing here is an HTTP route, a general transaction relay or a production
 * release path. The continuation remains inside fresh SDK role custody. */
import {same,hex,bytes} from '../../../shared/src/ghost-v4/abi.mjs';
import {FIXED_SCOPE} from './v48-local-plan.mjs';
import {FIXTURE_BASE,FIXTURE_QUOTE,withFreshLocalV48Fixture,bindFixtureDepositInput} from './v48-fresh-fixture.mjs';
import {makeFundingClients,prepareFixtureEnrollments,confirmFixtureEnrollments,prepareFixtureDeposit} from './v48-sdk-funding.mjs';
import {buildFixtureAtomicFundingBatch,checkFixtureFundingBalances} from './v48-atomic-funding.mjs';
import {openLocalEnrollmentWriter} from './v48-enrollment-writer.mjs';
import {makeLocalFundingOperator} from './v48-local-funding-operator.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 funding coordinator: '+m);};
const SOL='11111111111111111111111111111111';
const equal=(a,b)=>a instanceof Uint8Array&&b instanceof Uint8Array&&same(a,b);
const sig=/^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
/** Poll only authenticated reads. Absent rows and mixed roots can be pending;
 * any visible row that disagrees with the owner-signed write is fatal. */
export async function awaitEnrollmentSet({ringApi,client,prepared,assertLive,attempts=60,delay=()=>new Promise(r=>setTimeout(r,1000))}){
 need(prepared?.writes?.length===3&&Number.isInteger(attempts)&&attempts>0&&attempts<=120,'invalid enrollment observation bounds');
 for(let i=0;i<attempts;i++){
  await assertLive();let root=null,ready=true;
  for(const w of prepared.writes){
   const s=await ringApi.enrollmentState({trackingRegistry:prepared.registry,owner:w.owner},client);
   if(s===undefined){ready=false;continue;}
   need(s.seq===0n&&equal(s.viewingU,w.viewingU)&&['nullifierPk','listTag','ephU','ciphertext'].every(k=>equal(s.seal?.[k],w.seal[k])),'visible enrollment differs from signed write');
   need(s.root instanceof Uint8Array&&s.root.length===32,'invalid enrollment root');
   if(root===null)root=s.root;else if(!equal(root,s.root))ready=false;
  }
  if(ready)return confirmFixtureEnrollments({ringApi,client,prepared,assertLive});
  if(i+1<attempts)await delay();
 }
 throw Error('GHOST V48 funding coordinator: enrollment not finalized; preserve original signed request journal; do not retry writes');
}
function receipt(r,stage){need(r?.stage===stage&&r.state==='FINALIZED_LOCAL_MATCHED'&&sig.test(r.signature)&&Number.isSafeInteger(r.slot)&&r.slot>=0&&r.production==='BLOCKED','exact finalized funding receipt required');return r;}
/** The bootstrap adapter is explicitly responsible for actual exact-wire
 * submission, receipt verification, local account observations and independent
 * Merkle membership. No unsigned/prepared object can satisfy this flow.
 * Production must not implement this adapter as an arbitrary remote relay. */
export async function runFundingSequence({fixture,sdk,ringApi,clients,expected,tree,treeId,mint,ring,source,vault,funder,decodeAddress,encodeAddress,assertLive,writerFactory,operator,wait=awaitEnrollmentSet,use}){
 need(fixture?.scope===FIXED_SCOPE&&clients?.funding?.proofDataSource==='prover'&&clients?.movement?.proofDataSource==='client'&&typeof use==='function','fresh local SDK custody and separate clients required');
 need(typeof assertLive==='function'&&typeof writerFactory==='function'&&['fundFreshRoles','reserve','observeFunding','submitBaseBatch','submitQuoteDeposit','verifyCurrentMembership','observeReserved'].every(k=>typeof operator?.[k]==='function'),'complete local bootstrap adapter required');
 let stage='fresh-roles';const receipts=[];
 try{
  await assertLive();await operator.fundFreshRoles(fixture.publicRoles);
  stage='reservation';const reservation=fixture.reservation();
  const reservationReceipt=receipt(await operator.reserve(reservation,fixture.enrollmentRoles()),stage);receipts.push(reservationReceipt);
  const reserved=await operator.observeReserved({minSlot:reservationReceipt.slot});fixture.assertReserved(reserved);
  stage='enrollment-prepare';const args={ringApi,client:clients.funding,fixture,ring,expected,decodeAddress,assertLive};
  const prepared=await prepareFixtureEnrollments(args);
  const writer=await writerFactory(prepared);
  stage='enrollment-submit';const ack=await writer.submitAll();
  need(ack?.state==='WRITER_ACKNOWLEDGED_THREE_NOT_FINALIZED'&&ack.count===3&&ack.production==='BLOCKED','incomplete registry writer acknowledgement');
  stage='enrollment-finality';const confirmed=await wait({...args,prepared});
  need(confirmed?.status==='FINALIZED_ENROLLMENTS_MATCHED'&&confirmed.ring===ring&&confirmed.registry===expected.registry,'missing finalized enrollment set');
  const depositArgs={ringApi,sdk,client:clients.funding,fixture,confirmed,ring,mint,tree,treeId,decodeAddress,encodeAddress,assertLive};
  stage='base-prepare';const base=await prepareFixtureDeposit({...depositArgs,kind:'base',funder,sourceTokenAccount:source});
  const common={scope:FIXED_SCOPE,mint,source,vault,decodeAddress};
  const batch=buildFixtureAtomicFundingBatch({...common,fixture,deposit:base,funder,ring,observed:await operator.observeFunding({minSlot:reservationReceipt.slot}),encodeAddress});
  stage='base-submit';await assertLive();const b=receipt(await operator.submitBaseBatch(batch),stage);receipts.push(b);
  need(b.slot>=reservationReceipt.slot,'stale funding receipt');
  const balances=checkFixtureFundingBalances({...common,observed:await operator.observeFunding({minSlot:b.slot})});
  need(balances.slot>=b.slot,'stale funding snapshot');
  stage='quote-prepare';const quote=await prepareFixtureDeposit({...depositArgs,kind:'quote',funder:fixture.publicRoles.trader.address});
  stage='quote-submit';await assertLive();const q=receipt(await operator.submitQuoteDeposit(quote,fixture.enrollmentRoles().trader),stage);receipts.push(q);
  need(q.slot>=b.slot&&new Set(receipts.map(r=>r.signature)).size===3&&base.anchor!==quote.anchor,'repeated receipt or output commitment');
  stage='membership';await assertLive();
  const membership=await operator.verifyCurrentMembership({tree,treeId,anchors:[base.anchor,quote.anchor],minSlot:q.slot});
  need(membership?.state==='CURRENT_FINALIZED_MEMBERSHIP_VERIFIED'&&membership.tree===tree&&membership.treeId===treeId&&membership.slot>=q.slot&&membership.anchors?.join(',')===[base.anchor,quote.anchor].join(',')&&membership.proofs?.length===2,'current independently verified deposit membership required');
  fixture.assertReserved(await operator.observeReserved({minSlot:membership.slot}));
  const traderInput=bindFixtureDepositInput({sdk,utxo:quote.utxo,key:fixture.traderNullifierKey,address:fixture.traderAddress,ring:fixture.market.ring,treeId,asset:SOL,amount:FIXTURE_QUOTE,observedAnchor:bytes(quote.anchor,32),decodeAddress});
  const report=Object.freeze({scope:FIXED_SCOPE,state:'SDK_FUNDING_SEQUENCE_MATCHED_LOCAL_ONLY',enrollments:3,fundingTransactions:2,receiptCount:3,supply:FIXTURE_BASE.toString(),quote:FIXTURE_QUOTE.toString(),mintAuthorityRevoked:true,production:'BLOCKED'});
  stage='private-continuation';await assertLive();
  // SDK-generated owner identities and note openings stay within this callback.
  return await use({fixture,base,quote,traderInput,membership,clients,report});
 }catch(e){throw Error('GHOST V48 funding coordinator stopped at '+stage+'; preserve local evidence, no automatic retry',{cause:e});}
}
/** Actual pinned SDK entry. The authorized writer service must already be
 * running, and the bootstrap adapter must bind the fresh mint and local
 * deployment to the same validator. This function never starts that service. */
export async function withSdkOwnedLocalFunding({scope,pins,mint,funder,source,vault,treeId,deployment,expected,journalDirectory,signFunder,fundFreshRoles,verifyCurrentMembership},use){
 need(scope===FIXED_SCOPE&&deployment?.scope===FIXED_SCOPE&&process.env.ZOLANA_RING_SURFPOOL_FIXTURE==='1'&&process.env.ZOLANA_LOCALNET_URL==='http://127.0.0.1:23899','isolated synthetic validator required');
 const [{loadPinnedNativeSdk},ringApi,{PublicKey},{localRpc,validateDeployment,assertDeployment}]=await Promise.all([import('./sdk.mjs'),import('@heliuslabs/zolana-custom-rings'),import('@solana/web3.js'),import('./local-rpc.mjs')]);
 const sdk=await loadPinnedNativeSdk(),encodeAddress=b=>new PublicKey(b).toBase58(),decodeAddress=a=>new PublicKey(a).toBytes();
 return withFreshLocalV48Fixture({scope,pins,mint,feePayer:funder},async fixture=>{
  const ring=encodeAddress(fixture.market.ring),tree=encodeAddress(fixture.market.tree(treeId)),rpc=localRpc(),d=validateDeployment(deployment,{ring,encodeAddress,decodeAddress});
  for(const a of [mint,funder,source,vault,expected.registry,expected.writer,expected.servicePublicKey])need(encodeAddress(decodeAddress(a))===a,'noncanonical bootstrap address');
  const assertLive=()=>assertDeployment(rpc,d,{encodeAddress,commitment:'finalized'});await assertLive();
  const clients=await makeFundingClients({sdk,tree,treeId});
  const operator=await makeLocalFundingOperator({scope,fixture,deployment:d,source,vault,funder,journalDirectory,signFunder,fundFreshRoles,verifyCurrentMembership});
  const assertAuthorized=async()=>{await assertLive();const policy=await ringApi.fetchRingPolicy(clients.funding,ring);need(policy?.mode==='confidential'&&policy.hasPolicy===false&&policy.tracking===expected.registry&&policy.roles?.enrollmentWriter===expected.writer,'on-chain enrollment writer policy differs');};
  return runFundingSequence({fixture,sdk,ringApi,clients,expected,tree,treeId,mint,ring,source,vault,funder,decodeAddress,encodeAddress,assertLive,operator,writerFactory:prepared=>openLocalEnrollmentWriter({scope,prepared,expected,journalDirectory,assertAuthorized}) ,use});
 });
}
