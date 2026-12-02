/** Actual SDK planning entry point for a FRESH, synthetic, genesis-bound
 * V4 fixture. This is private application code, NOT a standalone acceptance
 * runner, browser API, wallet importer or proof/settlement authorization.
 * Requires a trusted local bootstrap which already holds the live SDK roles
 * and selected trader note. Nothing here reconstructs spent V4.7 inputs.
 */
import {bytes,hex,same} from '../../../shared/src/ghost-v4/abi.mjs';
import {requireMarket} from '../../../shared/src/ghost-v4/instructions.mjs';
import {applicationAction,normalizePlan,normalizeSelected} from '../../../shared/src/ghost-v4/proof-request.mjs';
import {composeMovement} from './compose.mjs';
import {withLocalReserveHolder} from './v48-custody.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 local plan: '+m);};
const slot=n=>({owner:n.owner,nullifierPublicKey:n.nullifierPublicKey,asset:n.asset,amount:n.amount});
const equalSlot=(a,b)=>a.owner===b.owner&&a.nullifierPublicKey===b.nullifierPublicKey&&a.asset===b.asset&&a.amount===b.amount;
export const FIXED_SCOPE='LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY';
export const FIXED_ACTION=Object.freeze(applicationAction({operation:'buy',input:100_000_000n,minimumOutput:1n}));
// Only the documented RpcAccount shape is exposed to planForProgram. No SDK
// submission capability, external URL, HTTP route or generic method proxy.
export function readOnlyPlannerClient(rpc,decodeAddress,encodeAddress){
 need(typeof rpc==='function','missing local account reader');
 return Object.freeze({async getAccount(address,context){
  need(typeof address==='string'&&encodeAddress(decodeAddress(address))===address,'invalid account address');
  context?.signal?.throwIfAborted?.();
  const result=await rpc('getAccountInfo',[address,{encoding:'base64',commitment:'finalized'}]);
  need(Number.isSafeInteger(result?.context?.slot)&&result.context.slot>=0&&Object.hasOwn(result,'value'),'invalid local response');
  if(result.value===null)return undefined;
  const a=result.value;
  need(a&&typeof a.owner==='string'&&encodeAddress(decodeAddress(a.owner))===a.owner&&Number.isSafeInteger(a.lamports)&&a.lamports>=0&&typeof a.executable==='boolean','invalid account metadata');
  need(Array.isArray(a.data)&&a.data.length===2&&a.data[1]==='base64'&&typeof a.data[0]==='string'&&a.data[0].length<=8*1024*1024,'invalid account encoding');
  const data=Buffer.from(a.data[0],'base64');
  need(data.toString('base64')===a.data[0]&&data.length<=4*1024*1024,'noncanonical or oversized account');
  return Object.freeze({owner:a.owner,lamports:BigInt(a.lamports),data:Uint8Array.from(data)});
 }});
}
export function checkFixedPlan({preview,plan,selected,treeId}){
 need(preview?.kind==='preview'&&preview.state?.version==='1'&&preview.state.quote==='97000000'&&preview.state.creatorDue==='900000'&&preview.state.platformDue==='2100000'&&preview.receipt?.[1]==='3223654693883'&&preview.receipt?.[6]==='3000000','fixed economic preview differs');
 need(plan?.outputTreeId===treeId&&Array.isArray(selected)&&selected.length===2&&Array.isArray(preview.inputs)&&preview.inputs.length===2&&Array.isArray(preview.outputs)&&preview.outputs.length===3&&Array.isArray(plan.outputs)&&plan.outputs.length===3,'fixed movement shape differs');
 need(selected.every((n,i)=>n.note.treeId===treeId&&equalSlot(slot(n.note),preview.inputs[i])),'selected input order differs');
 need(plan.outputs.every((n,i)=>n.treeId===treeId&&equalSlot(slot(n),preview.outputs[i])),'planned output order/amount differs');
 need(selected[1].note.amount==='100000000'&&selected[1].note.asset==='0'.repeat(64),'fixed trader input differs');
 need(plan.privateTxHash===plan.transactionHash&&new Set(selected.map(n=>n.nullifier)).size===2&&new Set(plan.outputs.map(n=>n.anchor)).size===3,'private frame or commitment shape differs');
 return Object.freeze({scope:'LOCAL_TS_PLAN_NOT_PROVEN_NOT_SUBMITTED',inputCount:2,outputCount:3,outputTreeId:treeId,version:'1',tokensRaw:'3223654693883',principalLamports:'97000000',feeLamports:'3000000',production:'BLOCKED'});
}
// The SDK's own HTTP transport may read the local ledger and request local
// test proofs. It must not be used to sign, submit, fund, or contact mainnet.
const LOCAL_RPC='http://127.0.0.1:23899';
const LOCAL_INDEXER='http://127.0.0.1:23784';
const LOCAL_PROVER='http://127.0.0.1:18001';
const LOCAL_RING_INDEXER='http://127.0.0.1:23786';
const RING_READ_METHODS=new Set(['getStorageMemberOpenings','getStorageMemberRecords','getStorageRecordPool','getTrackingOpenings','getTrackingRecordPool']);
const READ_METHODS=new Set(['getAccountInfo','getMultipleAccounts','getProgramAccounts','getBalance','getSlot','getBlockHeight','getLatestBlockhash','getGenesisHash','getTransaction','getSignatureStatuses','getMinimumBalanceForRentExemption']);
export function localSdkReadProveFetch(transport=globalThis.fetch){
 return async (input,init)=>{
  let request=new Request(input,init);const url=new URL(request.url);
  need([LOCAL_RPC,LOCAL_INDEXER,LOCAL_PROVER].includes(url.origin)&&!url.username&&!url.password,'nonlocal SDK request refused');
  need(!request.headers.has('authorization')&&!request.headers.has('cookie')&&['GET','POST'].includes(request.method),'unexpected SDK request');
  if(url.origin===LOCAL_RPC){
   need(request.method==='POST'&&url.pathname==='/'&&!url.search,'unexpected local RPC route');
   const body=await request.clone().json();
   need(body?.jsonrpc==='2.0'&&READ_METHODS.has(body.method),'SDK transport is read-only on the ledger');
  }
  if(url.origin===LOCAL_INDEXER){
   // CustomRingClient shares the SprApi endpoint with Photon. The pinned
   // fixture actually has a separate ring indexer on port 23786. Route only
   // the five named read methods, preserving the SDK's method path/body.
   need(request.method==='POST'&&!url.search,'unexpected indexer request');
   const body=await request.clone().json();
   need(body?.jsonrpc==='2.0'&&typeof body.method==='string'&&url.pathname==='/'+body.method,'indexer method/path differs');
   if(RING_READ_METHODS.has(body.method)){
    request=new Request(LOCAL_RING_INDEXER+url.pathname,{method:'POST',headers:request.headers,body:await request.text(),signal:request.signal});
   }
  }
  return transport(new Request(request,{redirect:'error',credentials:'omit',cache:'no-store'}));
 };
}
export function prepareLocalV48FirstBuyPlan(input){return prepare(input,false);}
// Runs the existing application proof pipeline against a supplied fresh local
// SDK custody context. Returns an encrypted prepared candidate, not an
// executable authorization. Real runtime verification is still required.
export function prepareLocalV48FirstBuyCandidate(input){return prepare(input,true);}
async function prepare(input,prove){
 // The public surface accepts only in-process SDK objects and an existing
 // encrypted genesis checkpoint. No seed/hex secret import or wallet transport.
 const {scope,pins,market,deployment,vault,checkpointId,worker,reserveAddress,reserveViewingKey,traderAddress,traderInput,traderNullifierKey,creatorAddress,platformAddress,assets,feePayer,treeId}=input;
 need(scope===FIXED_SCOPE&&deployment?.scope===FIXED_SCOPE,'local fixture scope required');
 need(Number.isInteger(treeId)&&treeId>=0&&treeId<=65535,'invalid tree');
 const [{PublicKey},{loadPinnedNativeSdk},{localRpc,validateDeployment,assertDeployment},{LocalKeys},{NullifierKey},rings,{AssetRegistry}]=await Promise.all([
  import('@solana/web3.js'),import('./sdk.mjs'),import('./local-rpc.mjs'),import('@heliuslabs/spr/client'),import('@heliuslabs/spr/keypair'),import('@heliuslabs/zolana-custom-rings'),import('@heliuslabs/spr/transaction')
 ]);
 const decodeAddress=a=>new PublicKey(a).toBytes(),encodeAddress=b=>new PublicKey(b).toBase58();
 const sdk=await loadPinnedNativeSdk();
 const stored=vault.restore(checkpointId),raw=bytes(stored.successorRecord,600),record=requireMarket(pins,market,raw);
 need(record.state==='pending'&&record.version===0n&&record.feeBps===300&&record.identity[0].every(b=>b===0xd6)&&record.identity[1].every(b=>b===0x4b),'only the fresh local fixed fixture is supported');
 need(stored.scope==='SEEDED_LOCAL_TEST_ONLY'&&stored.checkpoint.state.version==='0'&&stored.checkpoint.base.anchor===hex(record.base)&&stored.checkpoint.base.treeId===treeId&&stored.checkpoint.quote===null,'genesis checkpoint differs');
 need(assets instanceof AssetRegistry,'actual SDK asset registry required');
 const registry=assets.clone(),mint=encodeAddress(market.mint),sol=encodeAddress(new Uint8Array(32));
 need(registry.resolve(registry.assetId(mint))===mint&&registry.resolve(registry.assetId(sol))===sol,'asset registry differs');
 need(traderInput instanceof sdk.ProofInputUtxo&&traderNullifierKey instanceof NullifierKey&&reserveViewingKey&&traderAddress,'actual in-process SDK custody required');
 const d=validateDeployment(deployment,{ring:encodeAddress(market.ring),encodeAddress,decodeAddress});
 const rpc=localRpc(),read=readOnlyPlannerClient(rpc,decodeAddress,encodeAddress);
 const live=async()=>{const r=await rpc('getAccountInfo',[encodeAddress(market.market),{encoding:'base64',commitment:'finalized'}]);
  need(Number.isSafeInteger(r?.context?.slot)&&r.context.slot>=0&&r.value?.owner===encodeAddress(market.app)&&r.value.executable===false&&Array.isArray(r.value.data)&&r.value.data[1]==='base64','market account absent or invalid');
  need(r.value.data[0]===Buffer.from(raw).toString('base64'),'genesis head is not the current finalized head');};
 await assertDeployment(rpc,d,{encodeAddress,commitment:'finalized'});await live();
 // A planner should never invoke a prover or submit. Real proving remains
 // the existing preparePrivateOperation flow, once the new fixture supplies
 // its authenticated local prover context and retains the same commitment.
 const denied=async()=>{throw Error('GHOST V48 planning-only: proof capability denied');};
 // The source-level proof candidate path uses the same fixed local service
 // ports as the passing fixture. The SDK's real client is not available in
 // the authoring environment; its runtime contract must still be exercised.
 const ringClient=prove?await sdk.createCustomRingClient({solanaRpcUrl:LOCAL_RPC,solanaRpcSubscriptionsUrl:'ws://127.0.0.1:23900',indexerUrl:LOCAL_INDEXER,proverUrl:LOCAL_PROVER,tree:encodeAddress(market.tree(treeId)),treeId,commitment:'finalized',proofDataSource:'client',fetch:localSdkReadProveFetch()}):null;
 if(prove){
  const coreReport=await ringClient.checkProverProvingKeys();
  const ringReport=await ringClient.checkRingProvingKeys();
  need(coreReport?.keys?.length>0&&ringReport?.keys?.length>0,'empty SDK key verification report');
 }
 const proofService=prove?ringClient.proofService:Object.freeze({prove:denied,proveMerge:denied});
 return withLocalReserveHolder({core:{LocalKeys,NullifierKey},ring:rings,record,market,reserveAddress,reserveViewingKey,proofService,decodeAddress},async reserveKeys=>{
  const composed=await composeMovement({worker,pins,market,marketRecord:raw,checkpoint:stored.checkpoint,action:FIXED_ACTION,reserveKeys,traderAddress,traderInput,traderNullifierKey,creatorAddress,platformAddress,assets:registry,feePayer,treeId,sdk,decodeAddress,encodeAddress});
  if(prove){
   const {proveApplicationMovement}=await import('./flow.mjs');
   // The existing flow binds its application proof to the SAME SDK program
   // commitment that is used for the native proof. No replanning or bypass.
   const p=composed.preview;
   need(p.state?.version==='1'&&p.state.quote==='97000000'&&p.state.creatorDue==='900000'&&p.state.platformDue==='2100000'&&p.receipt?.[1]==='3223654693883'&&p.receipt?.[6]==='3000000','fixed economic preview differs');
   const result=await proveApplicationMovement({worker,vault,pins,market,marketRecord:raw,checkpoint:stored.checkpoint,trader:composed.trader,action:FIXED_ACTION,selected:composed.selected,transfer:composed.transfer,ringClient,writer:decodeAddress(traderAddress.solanaAddress())});
   need(result.scope==='LOCAL_PROVEN_NOT_SUBMITTED'&&result.archive?.status==='PREPARED_NOT_FINALIZED','candidate scope differs');
   await live();await assertDeployment(rpc,d,{encodeAddress,commitment:'finalized'});
   return result; // PRIVATE operator result, not a browser response.
  }
  const actual=await composed.transfer.planForProgram(read);
  const plan=normalizePlan(actual,{ring:market.ring,decodeAddress});
  const selected=composed.selected.map(n=>normalizeSelected(n,{ring:market.ring,decodeAddress}));
  const summary=checkFixedPlan({preview:composed.preview,plan,selected,treeId});
  await live();await assertDeployment(rpc,d,{encodeAddress,commitment:'finalized'});
  // Do not hand a live key holder, private note openings or a reusable
  // signing packet to the UI. A new complete proof flow must retain its plan
  // and key context in the private operator process through proving.
  return summary;
 });
}
