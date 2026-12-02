/** Local-only SDK funding preparation. The operator owns the ephemeral keys,
 * authorized registry writer, and atomic transaction submitter. No HTTP
 * route, real assets, mainnet, key import, automatic retry or authorization
 * to spend. A prepared enrollment or note is NOT a finalized chain record. */
import {createPublicKey,verify} from 'node:crypto';
import {bytes,hex,same} from '../../../shared/src/ghost-v4/abi.mjs';
import {FIXED_SCOPE,localSdkReadProveFetch} from './v48-local-plan.mjs';
import {FIXTURE_BASE,FIXTURE_QUOTE} from './v48-fresh-fixture.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 SDK funding: '+m);};
const SOL='11111111111111111111111111111111';
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const OWNER_ROLES=['creator','platform','trader'];
const SPKI=Buffer.from('302a300506032b6570032100','hex');
const scope='LOCAL_SDK_FUNDING_PREPARATION_ONLY';
const exact=(a,b)=>a instanceof Uint8Array&&b instanceof Uint8Array&&same(a,b);
const B58='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function signatureBytes(s){
 need(typeof s==='string'&&/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(s),'invalid enrollment signature encoding');
 let n=0n;for(const c of s)n=n*58n+BigInt(B58.indexOf(c));let h=n.toString(16);if(h.length%2)h='0'+h;
 const b=Buffer.concat([Buffer.alloc(s.match(/^1*/)[0].length),n===0n?Buffer.alloc(0):Buffer.from(h,'hex')]);
 need(b.length===64,'invalid enrollment signature width');return b;
}
function verifyOwnerSignature(owner,decodeAddress,message,signature){
 const publicKey=createPublicKey({key:Buffer.concat([SPKI,Buffer.from(decodeAddress(owner))]),type:'spki',format:'der'});
 return verify(null,Buffer.from(message),publicKey,Buffer.from(signature));
}
function canonicalAddress(a,decode,encode){need(typeof a==='string'&&encode(decode(a))===a,'noncanonical address');return a;}
function proofReport(report){need(Array.isArray(report?.keys)&&report.keys.length>0,'empty proving-key report');}
/** Testable, explicit separation of the two SDK proof-data modes. */
export async function makeFundingClients({sdk,tree,treeId,transport=localSdkReadProveFetch()}){
 need(Number.isInteger(treeId)&&treeId>=0&&treeId<=65535&&typeof tree==='string'&&typeof sdk?.createCustomRingClient==='function','invalid local client configuration');
 const config={solanaRpcUrl:'http://127.0.0.1:23899',solanaRpcSubscriptionsUrl:'ws://127.0.0.1:23900',indexerUrl:'http://127.0.0.1:23784',proverUrl:'http://127.0.0.1:18001',tree,treeId,commitment:'finalized',fetch:transport};
 const funding=await sdk.createCustomRingClient({...config,proofDataSource:'prover'});
 const movement=await sdk.createCustomRingClient({...config,proofDataSource:'client'});
 need(funding!==movement&&funding.proofDataSource==='prover'&&movement.proofDataSource==='client','SDK proof-data mode differs');
 for(const c of [funding,movement]){proofReport(await c.checkProverProvingKeys());proofReport(await c.checkRingProvingKeys());}
 return Object.freeze({funding,movement});
}
function assertPolicy(policy,expected){
 need(policy?.mode==='confidential'&&policy.hasPolicy===false&&policy.tracking===expected.registry&&policy.roles?.enrollmentWriter===expected.writer,'unexpected fixture policy, registry or enrollment writer');
}
/** Only signs the exact SDK enrollment message with the fresh role's own
 * signing key, never a generic message provided by a browser or writer. */
export function enrollmentOwnerSigner({holder,owner,message,decodeAddress}){
 need(holder?.curve?.()==='ed25519'&&holder.shieldedAddress().solanaAddress()===owner&&message instanceof Uint8Array&&message.length>0&&message.length<=144,'invalid local enrollment owner');
 const pinned=Uint8Array.from(message);let used=false;
 return Object.freeze({address:owner,async signMessages(messages){
  need(!used&&Array.isArray(messages)&&messages.length===1&&exact(messages[0]?.content,pinned),'unexpected or repeated enrollment signing message');
  used=true;const signature=await holder.sign(Uint8Array.from(pinned));need(signature instanceof Uint8Array&&signature.length===64,'invalid enrollment signature');
  need(verifyOwnerSignature(owner,decodeAddress,pinned,signature),'owner enrollment signature failed verification');
  return [Object.freeze({[owner]:Uint8Array.from(signature)})];
 }});
}
/** Prepare three owner-signed RegisterKey writes, each bound to the policy's
 * registry, owner, nullifier and viewing key. This does not submit them. */
export async function prepareFixtureEnrollments({ringApi,client,fixture,ring,expected,decodeAddress,assertLive}){
 need(typeof assertLive==='function'&&fixture?.scope===FIXED_SCOPE&&client?.proofDataSource==='prover','local funding capability required');
 await assertLive();assertPolicy(await ringApi.fetchRingPolicy(client,ring),expected);
 const roles=fixture.enrollmentRoles();const result=[];
 for(const name of OWNER_ROLES){
  const holder=roles[name],address=holder.shieldedAddress(),owner=address.solanaAddress();
  need(owner===fixture.publicRoles[name].address&&holder.curve()==='ed25519'&&address.nullifierPublicKey.some(x=>x!==0),'unexpected fresh owner role');
  need(await ringApi.enrollmentState({trackingRegistry:expected.registry,owner},client)===undefined,'owner already enrolled; do not retry');
  const ringKeys=ringApi.LocalRingKeys.fromKeypair(holder);let salt;
  try{
   salt=await ringKeys.listSalt(ring);
   need(salt instanceof Uint8Array&&salt.length===32,'invalid list salt');
   const {seal,proof}=await ringApi.proveEnrollment({holder,owner,trackingRegistry:expected.registry,listSalt:salt,client,prover:client});
   need(exact(seal.nullifierPk,address.nullifierPublicKey)&&proof instanceof Uint8Array&&proof.length===192,'enrollment proof or owner differs');
   for(const [key,len] of [['nullifierPk',32],['listTag',32],['ephU',32],['ciphertext',64]])need(seal[key] instanceof Uint8Array&&seal[key].length===len,'invalid enrollment seal');
   const viewingU=address.viewingPublicKey.u();
   const signed=await ringApi.enrollmentRequest({ringProgramId:ring,owner,seal,viewingU,proof},client);
   need(signed.ring===ring&&signed.registry===expected.registry&&signed.write?.owner===owner&&signed.write.change?.kind==='enroll','enrollment target changed');
   const record=signed.write.change.record;
   need(exact(record.viewingU,viewingU)&&['nullifierPk','listTag','ephU','ciphertext'].every(k=>exact(record[k],seal[k]))&&exact(signed.write.change.proof,proof),'signed enrollment contents changed');
   const message=ringApi.signedWrite(signed.write,expected.registry).message;
   const request=await ringApi.signEnrollment(signed,enrollmentOwnerSigner({holder,owner,message,decodeAddress}));
   need(request.ring===ring&&request.write===Buffer.from(ringApi.encodeEnrollmentWrite(signed.write)).toString('base64')&&verifyOwnerSignature(owner,decodeAddress,message,signatureBytes(request.signature)),'invalid signed enrollment request');
   result.push(Object.freeze({name,owner,request:Object.freeze({...request}),seal:Object.freeze(Object.fromEntries(['nullifierPk','listTag','ephU','ciphertext'].map(k=>[k,Uint8Array.from(seal[k])]))),viewingU:Uint8Array.from(viewingU)}));
  }finally{salt?.fill(0);ringKeys.destroy();}
 }
 await assertLive();assertPolicy(await ringApi.fetchRingPolicy(client,ring),expected);
 need(new Set(result.map(x=>x.owner)).size===3,'duplicate enrollment owner');
 return Object.freeze({scope,production:'BLOCKED',status:'SIGNED_ENROLLMENTS_NOT_SUBMITTED',registry:expected.registry,ring,writer:expected.writer,writes:Object.freeze(result)});
}
/** Use actual SDK tracking proof verification; all three records must be
 * visible under one current root. A writer acknowledgement alone is not
 * finality. No writes or retry in this function. */
export async function confirmFixtureEnrollments({ringApi,client,prepared,assertLive}){
 need(prepared?.scope===scope&&prepared.status==='SIGNED_ENROLLMENTS_NOT_SUBMITTED'&&prepared.writes?.length===3&&typeof assertLive==='function','invalid prepared enrollment set');
 await assertLive();const expected={registry:prepared.registry,writer:prepared.writer};assertPolicy(await ringApi.fetchRingPolicy(client,prepared.ring),expected);
 let root=null;
 for(const w of prepared.writes){const s=await ringApi.enrollmentState({trackingRegistry:prepared.registry,owner:w.owner},client);
  need(s&&s.seq===0n&&exact(s.viewingU,w.viewingU)&&['nullifierPk','listTag','ephU','ciphertext'].every(k=>exact(s.seal?.[k],w.seal[k])),'enrollment not finalized or differs from signed write');
  need(s.root instanceof Uint8Array&&s.root.length===32,'invalid tracking root');
  if(root===null)root=Uint8Array.from(s.root);else need(exact(s.root,root),'enrollment observations span different roots');
 }
 await assertLive();assertPolicy(await ringApi.fetchRingPolicy(client,prepared.ring),expected);
 return Object.freeze({scope,production:'BLOCKED',status:'FINALIZED_ENROLLMENTS_MATCHED',registry:prepared.registry,ring:prepared.ring,root:hex(root),owners:Object.freeze(prepared.writes.map(w=>w.owner))});
}
/** Fixed reserve SPL deposit and trader SOL deposit only. Return an SDK
 * instruction and private Utxo object, not a transaction or spendable note.
 * The original atomic issue/revoke/deposit and independently observed ledger
 * checks are still required before either output is used. */
export async function prepareFixtureDeposit({ringApi,sdk,client,fixture,confirmed,ring,mint,tree,treeId,kind,funder,sourceTokenAccount,decodeAddress,encodeAddress,assertLive}){
 need(fixture?.scope===FIXED_SCOPE&&client?.proofDataSource==='prover'&&typeof assertLive==='function','local prover-backed deposit required');
 need(confirmed?.scope===scope&&confirmed.status==='FINALIZED_ENROLLMENTS_MATCHED'&&confirmed.ring===ring&&OWNER_ROLES.every(n=>confirmed.owners.includes(fixture.publicRoles[n].address)),'matching finalized enrollment required');
 need(['base','quote'].includes(kind)&&Number.isInteger(treeId)&&treeId>=0&&treeId<=65535,'fixed local deposit only');
 const recipient=kind==='base'?fixture.reserveAddress:fixture.traderAddress,asset=kind==='base'?mint:SOL,amount=kind==='base'?FIXTURE_BASE:FIXTURE_QUOTE;
 for(const a of [ring,mint,tree,funder,recipient.solanaAddress()])canonicalAddress(a,decodeAddress,encodeAddress);
 need(mint!==SOL&&encodeAddress(fixture.market.mint)===mint&&encodeAddress(fixture.market.ring)===ring,'wrong market asset or ring');
 need(kind==='base'?recipient.signingPublicKey.signatureType()==='pda'&&sourceTokenAccount&&canonicalAddress(sourceTokenAccount,decodeAddress,encodeAddress):sourceTokenAccount===undefined&&funder===fixture.publicRoles.trader.address,'unexpected deposit source');
 await assertLive();let frame;
 try{
  frame=await ringApi.PreparedRingDeposit.prepare({client,ringProgramId:ring,feePayer:funder,depositor:funder,tree,recipient:{kind:'confidential',address:recipient},asset,amount,...(kind==='base'?{splTokenAccount:sourceTokenAccount,splTokenProgram:TOKEN}:{})});
  const p=await frame.prove(client),u=p?.utxo,ix=p?.instruction;
  need(u instanceof sdk.Utxo&&u.amount===amount&&u.asset===asset&&u.ringProgramId===ring&&exact(u.owner.toBytes(),recipient.signingPublicKey.toBytes())&&u.data.isEmpty(),'deposit output differs');
  need(ix?.programAddress===ring&&ix.data instanceof Uint8Array&&ix.data.length>0&&ix.data.length<=4096&&Array.isArray(ix.accounts)&&ix.accounts.length>0&&ix.accounts.length<=128,'invalid deposit instruction');
  const signers=ix.accounts.filter(a=>a.role===2||a.role===3).map(a=>a.address);
  need(signers.includes(funder)&&signers.every(a=>a===funder),'unexpected deposit signer');
  for(const a of ix.accounts){canonicalAddress(a.address,decodeAddress,encodeAddress);need([0,1,2,3].includes(a.role)&&!Object.hasOwn(a,'signer'),'unexpected account metadata');}
  const anchor=u.hash(recipient.nullifierPublicKey,treeId);need(anchor instanceof Uint8Array&&anchor.length===32&&anchor.some(x=>x!==0),'invalid deposit commitment');
  await assertLive();return Object.freeze({scope,status:'PROVEN_DEPOSIT_NOT_SUBMITTED',production:'BLOCKED',kind,asset,amount,anchor:hex(anchor),instruction:ix,utxo:u});
 }finally{frame?.destroy();}
}
/** Actual pinned SDK entry. Scope the clients to a trusted local operator;
 * call this only after ring setup and before any funding. Neither this nor
 * the helper functions connect an arbitrary registry writer or submitter. */
export async function withLocalSdkFunding({scope:requested,pins,fixture,deployment,treeId,expected},use){
 need(requested===FIXED_SCOPE&&deployment?.scope===FIXED_SCOPE&&fixture?.scope===FIXED_SCOPE&&typeof use==='function','local synthetic fixture required');
 need(process.env.ZOLANA_RING_SURFPOOL_FIXTURE==='1'&&process.env.ZOLANA_LOCALNET_URL==='http://127.0.0.1:23899','isolated validator required');
 const [{loadPinnedNativeSdk},ringApi,{PublicKey},{localRpc,validateDeployment,assertDeployment}]=await Promise.all([import('./sdk.mjs'),import('@heliuslabs/zolana-custom-rings'),import('@solana/web3.js'),import('./local-rpc.mjs')]);
 const sdk=await loadPinnedNativeSdk(),encodeAddress=b=>new PublicKey(b).toBase58(),decodeAddress=a=>new PublicKey(a).toBytes(),market=fixture.market;
 need(pins.domain.every(b=>b===0xd6)&&market.app.every(b=>b===0x4b),'wrong local coordinator');
 const ring=encodeAddress(market.ring),mint=encodeAddress(market.mint),tree=encodeAddress(market.tree(treeId));
 canonicalAddress(expected.registry,decodeAddress,encodeAddress);canonicalAddress(expected.writer,decodeAddress,encodeAddress);
 const d=validateDeployment(deployment,{ring,encodeAddress,decodeAddress}),rpc=localRpc(),assertLive=()=>assertDeployment(rpc,d,{encodeAddress,commitment:'finalized'});
 await assertLive();const {funding,movement}=await makeFundingClients({sdk,tree,treeId});
 let prepared=null,confirmed=null,active=true;const deposits=new Set();const live=()=>need(active,'funding session closed');
 try{return await use(Object.freeze({async prepareEnrollments(){live();need(prepared===null,'enrollment preparation already attempted');prepared=false;prepared=await prepareFixtureEnrollments({ringApi,client:funding,fixture,ring,expected,decodeAddress,assertLive});return prepared;},async confirmEnrollments(){live();need(prepared&&confirmed===null,'signed enrollment set required');confirmed=await confirmFixtureEnrollments({ringApi,client:funding,prepared,assertLive});return confirmed;},async prepareDeposit(kind,{funder,sourceTokenAccount}={}){live();need(confirmed&&!deposits.has(kind),'finalized enrollment or fresh deposit required');deposits.add(kind);return prepareFixtureDeposit({ringApi,sdk,client:funding,fixture,confirmed,ring,mint,tree,treeId,kind,funder,sourceTokenAccount,decodeAddress,encodeAddress,assertLive});},movementClient(){live();need(confirmed,'enrollment not finalized');return movement;}}));}finally{active=false;}
}
