/** Fixed, fresh local test fixture only. No signing-key import, wallet API,
 * arbitrary recipient, key file, mainnet or submission capability. The local
 * Rust bootstrap owns enrollment and funding. This test adapter receives only
 * its newly generated disposable note-role material via the private child pipe.
 * It MUST NOT be reused with real or previously existing wallet identities. */
import {bytes,hex,same} from '../../../shared/src/ghost-v4/abi.mjs';
import {requireMarket} from '../../../shared/src/ghost-v4/instructions.mjs';
import {normalizeSelected,normalizePlan} from '../../../shared/src/ghost-v4/proof-request.mjs';
import {composeMovement} from './compose.mjs';
import {withLocalReserveHolder} from './v48-custody.mjs';
import {FIXED_SCOPE,FIXED_ACTION,checkFixedPlan,localSdkReadProveFetch} from './v48-local-plan.mjs';
import {bindFixtureDepositInput} from './v48-fresh-fixture.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 live fixture: '+m);};
const eq=(a,b)=>a&&b&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>a[k]===b[k]);
// Pure check for the test protocol. The actual Rust fixture independently
// checks current membership and note amounts after settlement.
export function checkFixturePlanOutput(plan,checkpoint,treeId){
 need(Array.isArray(plan?.outputs)&&plan.outputs.length===3&&plan.outputTreeId===treeId,'unexpected live plan');
 const [base,quote,trader]=plan.outputs;
 need(base.amount==='996776345306117'&&quote.amount==='100000000'&&trader.amount==='3223654693883','unexpected output amounts');
 need(base.anchor===checkpoint.base.anchor&&quote.anchor===checkpoint.quote.anchor&&base.treeId===treeId&&quote.treeId===treeId&&trader.treeId===treeId,'successor commitments differ');
 need(new Set(plan.outputs.map(o=>o.anchor)).size===3,'duplicate live commitments');
 for(const o of plan.outputs){bytes(o.anchor,32);bytes(o.blinding,32);}
 return {anchors:plan.outputs.map(o=>o.anchor),traderBlinding:trader.blinding};
}
export function validateFixtureRoles({record,market,ctx,addresses,viewingKey,nullifierKey,decodeAddress}){
 const {reserve,creator,platform,trader}=addresses;
 const role=(a,r)=>same(decodeAddress(a.solanaAddress()),r.owner)&&same(a.nullifierPublicKey,r.nullifier);
 need(record.state==='pending'&&record.version===0n&&record.feeBps===300&&record.identity[0].every(b=>b===0xd6)&&record.identity[1].every(b=>b===0x4b),'fresh pending local record required');
 need(reserve.signingPublicKey.signatureType()==='pda'&&same(decodeAddress(reserve.solanaAddress()),market.reserve)&&role(reserve,record.roles[0])&&role(creator,record.roles[1])&&role(platform,record.roles[2]),'fixture role mismatch');
 need([creator,platform,trader].every(a=>a.signingPublicKey.signatureType()==='ed25519')&&new Set([ctx.payer,reserve.solanaAddress(),creator.solanaAddress(),platform.solanaAddress(),trader.solanaAddress()]).size===5,'distinct fixture roles required');
 need(creator.solanaAddress()===ctx.creator&&platform.solanaAddress()===ctx.platform&&trader.solanaAddress()===ctx.traderAddress,'fixture signer mismatch');
 need(same(viewingKey.publicKey().toBytes(),reserve.viewingPublicKey.toBytes())&&same(nullifierKey.publicKey(),trader.nullifierPublicKey),'fresh fixture role key mismatch');
 need(ctx.trader.owner===hex(decodeAddress(trader.solanaAddress()))&&ctx.trader.nullifierPublicKey===hex(trader.nullifierPublicKey),'trader identity mismatch');
}
export async function proveLiveFixtureMovement({ctx,worker,vault,pins,market,marketRecord,checkpoint,treeId,deployment}){
 need(ctx?.schema==='GHOST_V48_FRESH_RUST_FUNDED_TS_FIXTURE_1'&&deployment?.scope===FIXED_SCOPE&&process.env.ZOLANA_RING_SURFPOOL_FIXTURE==='1'&&process.env.ZOLANA_LOCALNET_URL==='http://127.0.0.1:23899','fresh isolated fixture only');
 const [{PublicKey},{loadPinnedNativeSdk},{localRpc,assertDeployment,validateDeployment},{LocalKeys},keys,rings,{AssetRegistry},{proveApplicationMovement}]=await Promise.all([
  import('@solana/web3.js'),import('./sdk.mjs'),import('./local-rpc.mjs'),import('@heliuslabs/spr/client'),import('@heliuslabs/spr/keypair'),import('@heliuslabs/zolana-custom-rings'),import('@heliuslabs/spr/transaction'),import('./flow.mjs')]);
 const sdk=await loadPinnedNativeSdk();
 const encodeAddress=b=>new PublicKey(b).toBase58(),decodeAddress=a=>new PublicKey(a).toBytes();
 const record=requireMarket(pins,market,marketRecord),ring=encodeAddress(market.ring),mint=encodeAddress(market.mint);
 const d=validateDeployment(deployment,{ring,encodeAddress,decodeAddress}),rpc=localRpc();
 async function live(){
  await assertDeployment(rpc,d,{encodeAddress,commitment:'finalized'});
  const r=await rpc('getAccountInfo',[encodeAddress(market.market),{encoding:'base64',commitment:'finalized'}]);
  need(r?.value?.owner===encodeAddress(market.app)&&r.value.executable===false&&r.value.data?.[1]==='base64'&&r.value.data[0]===Buffer.from(marketRecord).toString('base64'),'fresh finalized market changed');
 }
 await live();
 console.error("GHOST_V48_TS_STAGE key-bindings");
 const addresses=Object.fromEntries(['reserve','creator','platform','trader'].map(role=>[role,keys.ShieldedAddress.fromBytes(bytes(ctx.roles[role],99))]));
 let viewingKey,nullifierKey,vb,nb;
 try{
  // Disposable local-only custody. Never return or log these values. The JS
  // runtime cannot promise erasure of the serialized strings or all copies.
  vb=bytes(ctx.fixtureReserveViewing,32);nb=bytes(ctx.fixtureTraderNullifier,31);
  delete ctx.fixtureReserveViewing;delete ctx.fixtureTraderNullifier;
  viewingKey=keys.ViewingKey.fromBytes(vb);nullifierKey=keys.NullifierKey.fromSecret(nb);
  vb.fill(0);nb.fill(0);
  validateFixtureRoles({record,market,ctx,addresses,viewingKey,nullifierKey,decodeAddress});
  need(typeof ctx.assetId==='string'&&/^[1-9][0-9]{0,19}$/.test(ctx.assetId)&&BigInt(ctx.assetId)>1n,'invalid fixture asset registry mapping');
  // This mapping originates from the pinned Rust bootstrap's local mint
  // registration (not from a browser or an arbitrary remote registry).
  const assets=new AssetRegistry([[BigInt(ctx.assetId),mint]]);
  const selected=ctx.traderDeposit;const n=selected.note,sol='11111111111111111111111111111111';
  need(n.treeId===treeId&&n.asset==='0'.repeat(64)&&n.amount==='100000000','wrong fixed local deposit');
  const utxo=new sdk.Utxo({owner:addresses.trader.signingPublicKey,asset:sol,amount:100_000_000n,blinding:bytes(n.blinding,32),ringProgramId:ring});
  const traderInput=bindFixtureDepositInput({sdk,utxo,key:nullifierKey,address:addresses.trader,ring:market.ring,treeId,asset:sol,amount:100_000_000n,observedAnchor:bytes(n.anchor,32),decodeAddress});
  const observed=normalizeSelected(traderInput,{ring:market.ring,decodeAddress});
  need(eq(observed.note,n)&&observed.nullifier===selected.nullifier,'SDK trader opening/nullifier does not match funded note');
  console.error("GHOST_V48_TS_STAGE sdk-client");
  const ringClient=await sdk.createCustomRingClient({solanaRpcUrl:'http://127.0.0.1:23899',solanaRpcSubscriptionsUrl:'ws://127.0.0.1:23900',indexerUrl:'http://127.0.0.1:23784',proverUrl:'http://127.0.0.1:18001',tree:encodeAddress(market.tree(treeId)),treeId,commitment:'finalized',proofDataSource:'client',fetch:localSdkReadProveFetch()});
  console.error("GHOST_V48_TS_STAGE proving-key-check");
  const coreReport=await ringClient.checkProverProvingKeys(),ringReport=await ringClient.checkRingProvingKeys();
  need(coreReport?.keys?.length>0&&ringReport?.keys?.length>0,'empty prover key check');
  console.error('GHOST_V48_TS_KEY_AND_NOTE_BINDINGS PASS');
  return await withLocalReserveHolder({core:{LocalKeys,NullifierKey:keys.NullifierKey},ring:rings,record,market,reserveAddress:addresses.reserve,reserveViewingKey:viewingKey,proofService:ringClient.proofService,decodeAddress},async reserveKeys=>{
   console.error("GHOST_V48_TS_STAGE compose");
   const composed=await composeMovement({worker,pins,market,marketRecord,checkpoint,action:FIXED_ACTION,reserveKeys,traderAddress:addresses.trader,traderInput,traderNullifierKey:nullifierKey,creatorAddress:addresses.creator,platformAddress:addresses.platform,assets,feePayer:ctx.payer,treeId,sdk,decodeAddress,encodeAddress});
   let plan=null;
   // Capture the exact plan used by the existing proof flow. Never replan
   // or fabricate a separate plan for the assertion.
   const transfer=Object.freeze({async planForProgram(client,context){
    need(plan===null,'unexpected second plan');console.error('GHOST_V48_TS_STAGE plan');const actual=await composed.transfer.planForProgram(client,context);plan=normalizePlan(actual,{ring:market.ring,decodeAddress});
    checkFixedPlan({preview:composed.preview,plan,selected:composed.selected.map(x=>normalizeSelected(x,{ring:market.ring,decodeAddress})),treeId});
    console.error('GHOST_V48_ACTUAL_TYPESCRIPT_PLAN PASS');return actual;
   },withProgram(commitment){need(plan!==null,'plan required');console.error('GHOST_V48_TS_STAGE native-proof');return composed.transfer.withProgram(commitment);}});
   const candidate=await proveApplicationMovement({worker,vault,pins,market,marketRecord,checkpoint,trader:composed.trader,action:FIXED_ACTION,selected:composed.selected,transfer,ringClient,writer:decodeAddress(ctx.traderAddress)});
   need(plan!==null&&candidate.scope==='LOCAL_PROVEN_NOT_SUBMITTED'&&candidate.archive?.status==='PREPARED_NOT_FINALIZED','missing real native/application proof');
   const archived=vault.restore(candidate.archive.id);
   const verification=checkFixturePlanOutput(plan,archived.checkpoint,treeId);
   await live();console.error('GHOST_V48_ACTUAL_TYPESCRIPT_NATIVE_PROOF PASS');
   return {candidate,verification};
  });
 }finally{vb?.fill(0);nb?.fill(0);delete ctx.fixtureReserveViewing;delete ctx.fixtureTraderNullifier;try{viewingKey?.destroy();}finally{nullifierKey?.destroy();}}
}
