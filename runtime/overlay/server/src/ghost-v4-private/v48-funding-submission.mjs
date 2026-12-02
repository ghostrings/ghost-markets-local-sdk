/** Fixed synthetic funding transaction submission boundary. Only an internal
 * operator using the pinned SDK fixture may invoke it. There is no browser
 * endpoint, general-purpose relay, production context or automatic retry.
 * The exact signed message is journaled before the single local RPC send. */
import fs from 'node:fs';
import path from 'node:path';
import {createPublicKey,verify} from 'node:crypto';
import {FIXED_SCOPE} from './v48-local-plan.mjs';
import {reviewDigest,snapshotTransaction,verifyWalletReturn} from '../../../shared/src/ghost-v4/v1-review.mjs';
import {localRpc,validateDeployment,assertDeployment,lifetime,simulateSigned,finalizedWire,sha} from './local-rpc.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 funding submission: '+m);};
const SPKI=Buffer.from('302a300506032b6570032100','hex');
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const address=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const sig=/^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const stages=['reservation','base-submit','quote-submit'];
function privateDir(dir){const s=fs.lstatSync(dir);need(path.isAbsolute(dir)&&path.resolve(dir)===dir&&!dir.startsWith('/mnt/')&&fs.realpathSync(dir)===dir&&s.isDirectory()&&!s.isSymbolicLink()&&s.uid===process.getuid()&&(s.mode&0o077)===0,'unsafe funding journal directory');}
function writeOnce(dir,name,record){const fd=fs.openSync(path.join(dir,name),fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW|fs.constants.O_WRONLY,0o600);try{fs.writeFileSync(fd,JSON.stringify(record)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}const d=fs.openSync(dir,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY);try{fs.fsyncSync(d);}finally{fs.closeSync(d);}}
function copyIx(ix){need(address.test(ix?.programAddress)&&Array.isArray(ix.accounts)&&ix.accounts.length>0&&ix.accounts.length<=64&&ix.data instanceof Uint8Array&&ix.data.length>0&&ix.data.length<=4096,'invalid reviewed instruction');return {programAddress:ix.programAddress,accounts:ix.accounts.map(a=>{need(address.test(a?.address)&&[0,1,2,3].includes(a.role)&&!Object.hasOwn(a,'signer'),'invalid account metadata');return {address:a.address,role:a.role};}),data:Uint8Array.from(ix.data)};}
/** Testable one-shot state machine; wire compilation and signature checks
 * remain in the private live adapter below. A missing/rejected receipt stops
 * this session. Its durable intent is retained; no retries or resubmissions. */
export function bindFixedFundingSubmission({scope,journalDirectory,deployment,assertLive,prepare,send,readFinalized,attempts=60,delay=()=>new Promise(r=>setTimeout(r,1000))}){
 need(scope===FIXED_SCOPE&&deployment?.scope===FIXED_SCOPE&&address.test(deployment.genesisHash)&&[assertLive,prepare,send,readFinalized,delay].every(x=>typeof x==='function')&&Number.isInteger(attempts)&&attempts>0&&attempts<=120,'isolated funding submission capabilities required');
 privateDir(journalDirectory);let index=0,active=false,stopped=false;
 return Object.freeze({async submit(stage,input){
  need(!active&&!stopped&&stage===stages[index],'funding sequence is stopped, busy or out of order');active=true;
  try{
   await assertLive();
   // Reserve the stage before asking for signatures. A new process must not
   // repeat a partially prepared funding sequence using this journal.
   writeOnce(journalDirectory,stage+'.started.json',{schema:'GHOST_V48_FUNDING_STARTED_1',stage,genesisHash:deployment.genesisHash,production:'BLOCKED'});
   const p=await prepare(stage,input);
   need(sig.test(p?.signature)&&p.wire instanceof Uint8Array&&p.wire.length>0&&p.wire.length<=4096&&/^[0-9a-f]{64}$/.test(p.messageSha256),'invalid reviewed signed funding transaction');
   const wire=Uint8Array.from(p.wire),wireSha256=sha(wire),intent={schema:'GHOST_V48_FUNDING_INTENT_1',stage,genesisHash:deployment.genesisHash,signature:p.signature,wireSha256,messageSha256:p.messageSha256,production:'BLOCKED'};
   await assertLive();writeOnce(journalDirectory,stage+'.pending.json',intent);
   let ack='UNKNOWN';try{if(await send(wire)===intent.signature)ack='MATCHED';}catch{}
   // Even after an unknown acknowledgement, the only permitted operation is
   // the exact receipt read. Never sign a replacement or resend the bytes.
   for(let i=0;i<attempts;i++){
    await assertLive();const r=await readFinalized(intent.signature,intent.wireSha256);
    if(r!==null){need(r.accepted===true&&Number.isSafeInteger(r.slot)&&r.slot>=0,'funding transaction rejected or malformed receipt');
     const result={stage,state:'FINALIZED_LOCAL_MATCHED',signature:intent.signature,slot:r.slot,acknowledgment:ack,production:'BLOCKED'};
     writeOnce(journalDirectory,stage+'.receipt.json',{intent,result});index++;return Object.freeze(result);}
    if(i+1<attempts)await delay();
   }
   throw Error('GHOST V48 funding submission: outcome unknown; preserve journal; no retry');
  }catch(e){stopped=true;throw e;}finally{active=false;}
 }});
}
function instructionDigest(ix){return sha(JSON.stringify(ix.map(i=>({programAddress:i.programAddress,accounts:i.accounts,data:Buffer.from(i.data).toString('hex')}))));}
/** Compose exact SDK-generated reservation and funding instructions into
 * the existing v1 codec. The trusted local fixture supplies a signer for its
 * disposable mint authority; SDK-generated role keys sign in-process. */
export async function makeLocalFundingSubmission({scope,fixture,deployment,source,vault,funder,journalDirectory,signFunder,assertFresh}){
 need(scope===FIXED_SCOPE&&fixture?.scope===FIXED_SCOPE&&deployment?.scope===FIXED_SCOPE&&process.env.ZOLANA_RING_SURFPOOL_FIXTURE==='1'&&process.env.ZOLANA_LOCALNET_URL==='http://127.0.0.1:23899'&&typeof signFunder==='function'&&typeof assertFresh==='function','trusted synthetic local bootstrap required');
 const [kit,{PublicKey},{composeV1,decompileMessage,requiredSigners}]=await Promise.all([import('@solana/kit'),import('@solana/web3.js'),import('../../../shared/src/tx.ts')]);
 const encode=b=>new PublicKey(b).toBase58(),decode=a=>new PublicKey(a).toBytes(),ring=encode(fixture.market.ring),mint=encode(fixture.market.mint),app=encode(fixture.market.app);
 need(app===encode(new Uint8Array(32).fill(0x4b))&&fixture.feePayer===funder&&[source,vault,funder].every(a=>encode(decode(a))===a),'local synthetic identities differ');
 const roles=fixture.enrollmentRoles(),roleAddresses=Object.fromEntries(Object.entries(roles).map(([k,h])=>[k,h.shieldedAddress().solanaAddress()]));
 const rpc=localRpc(),d=validateDeployment(deployment,{ring,encodeAddress:encode,decodeAddress:decode}),assertLive=()=>assertDeployment(rpc,d,{encodeAddress:encode,commitment:'finalized'});
 function expectedStage(stage,input){
  if(stage==='reservation'){
   const own=fixture.reservation(),raw=own.instruction;
   need(Buffer.from(input?.record??[]).equals(Buffer.from(own.record)),'reservation differs from fresh SDK roles');
   const ix={programAddress:encode(raw.program),accounts:raw.accounts.map(a=>({address:encode(a.address),role:(a.signer?2:0)+(a.writable?1:0)})),data:raw.data};
   return {instructions:[copyIx(ix)],payer:funder,signers:[funder,roleAddresses.creator,roleAddresses.platform],units:300000};
  }
  if(stage==='base-submit'){
   need(input?.scope==='LOCAL_SDK_FUNDING_PREPARATION_ONLY'&&input.status==='ATOMIC_FUNDING_BATCH_PREPARED_NOT_SUBMITTED'&&input.production==='BLOCKED'&&input.instructions?.length===3,'reviewed SDK atomic funding batch required');
   const instructions=input.instructions.map(copyIx),[i,r,p]=instructions;
   need(i.programAddress===TOKEN&&r.programAddress===TOKEN&&p.programAddress===ring&&i.data.length===9&&i.data[0]===7&&Buffer.from(i.data).readBigUInt64LE(1)===1_000_000_000_000_000n&&Buffer.from(r.data).equals(Buffer.from([6,0,0])),'wrong fixed atomic funding batch');
   need(JSON.stringify(i.accounts)===JSON.stringify([{address:mint,role:1},{address:source,role:1},{address:funder,role:2}])&&JSON.stringify(r.accounts)===JSON.stringify([{address:mint,role:1},{address:funder,role:2}])&&p.accounts.some(a=>a.address===source&&a.role===1)&&p.accounts.some(a=>a.address===vault&&a.role===1),'funding account order differs');
   return {instructions,payer:funder,signers:[funder],units:1400000};
  }
  need(stage==='quote-submit'&&input?.scope==='LOCAL_SDK_FUNDING_PREPARATION_ONLY'&&input.status==='PROVEN_DEPOSIT_NOT_SUBMITTED'&&input.production==='BLOCKED'&&input.kind==='quote'&&input.asset==='11111111111111111111111111111111'&&input.amount===100000000n&&input.instruction?.programAddress===ring,'reviewed fixed SDK SOL deposit required');
  return {instructions:[copyIx(input.instruction)],payer:roleAddresses.trader,signers:[roleAddresses.trader],units:1400000};
 }
 const verifySig=(who,m,s)=>Promise.resolve(verify(null,Buffer.from(m),createPublicKey({key:Buffer.concat([SPKI,Buffer.from(decode(who))]),type:'spki',format:'der'}),Buffer.from(s)));
 const prepare=async(stage,input)=>{
  const e=expectedStage(stage,input),digest=instructionDigest(e.instructions);await assertFresh(stage,input);await assertLive();
  const life=await lifetime(rpc);let t=snapshotTransaction(composeV1({feePayer:kit.address(e.payer),lifetime:life,instructions:e.instructions,computeUnitLimit:e.units,priorityFeeLamports:0n}));
  const decoded=decompileMessage(t.messageBytes),required=requiredSigners(kit.address(e.payer),e.instructions);
  need(decoded.version===1&&decoded.feePayer===e.payer&&decoded.instructions.length===e.instructions.length&&decoded.computeUnitLimit===e.units&&decoded.lifetime?.blockhash===life.blockhash&&(decoded.priorityFeeLamports??0n)===0n,'compiled funding message differs');
  // Decompiled global account roles can be promoted when a key is writable in
  // another instruction; require exact program, account order, and data. The
  // actual signer set must still equal the independently specified role set.
  for(let i=0;i<e.instructions.length;i++){const a=e.instructions[i],b=decoded.instructions[i];need(a.programAddress===b.programAddress&&a.accounts.map(x=>x.address).join(',')===b.accounts?.map(x=>x.address).join(',')&&Buffer.from(a.data).equals(Buffer.from(b.data??[])),'compiled funding instruction differs');}
  need(required.length===e.signers.length&&required.every(a=>e.signers.includes(a))&&Object.keys(t.signatures).length===required.length&&required.every(a=>t.signatures[a]===null),'funding signer set differs');
  const messageSha256=await reviewDigest(t);
  for(const who of required){
   const m=Uint8Array.from(t.messageBytes),role=Object.keys(roleAddresses).find(k=>roleAddresses[k]===who);
   const s=who===funder?await signFunder(Object.freeze({scope:FIXED_SCOPE,stage,signer:who,messageSha256,message:m})):await roles[role].sign(m);
   need(s instanceof Uint8Array&&s.length===64,'invalid synthetic funding signature');
   t=await verifyWalletReturn(t,{messageBytes:t.messageBytes,signatures:{...t.signatures,[who]:Uint8Array.from(s)}},who,verifySig);
  }
  need(await reviewDigest(t)===messageSha256&&instructionDigest(expectedStage(stage,input).instructions)===digest,'reviewed funding instruction changed');
  await assertFresh(stage,input);await assertLive();const height=await rpc('getBlockHeight',[{commitment:'confirmed'}]);need(Number.isSafeInteger(height)&&height>=0&&BigInt(height)<=life.lastValidBlockHeight,'funding message expired');
  const wire=new Uint8Array(kit.getTransactionEncoder().encode(t));need(wire.length<=4096,'funding packet exceeds v1 limit');await simulateSigned(rpc,Buffer.from(wire).toString('base64'));
  return {wire,messageSha256,signature:kit.getSignatureFromTransaction(t)};
 };
 return bindFixedFundingSubmission({scope,journalDirectory,deployment:d,assertLive,prepare,send:wire=>rpc('sendTransaction',[Buffer.from(wire).toString('base64'),{encoding:'base64',skipPreflight:false,preflightCommitment:'confirmed',maxRetries:0}]),readFinalized:(s,h)=>finalizedWire(rpc,s,h)});
}
