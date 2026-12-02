/** Fixed-fixture browser fee payer handoff. No wallet seeds, generic signing,
 * arbitrary message input, external network or submission. */
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {STEPS} from './browser-review-v48.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 extension review: '+m);};
const addr=s=>typeof s==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const tagFor=s=>s==='open'?'GHLPRFO4':s.startsWith('append-')?'GHLPRFA4':s==='seal'?'GHLPRFS4':s==='bind'?'GHLINIT4':'GHPUBL4!';
const b64=b=>Buffer.from(b).toString('base64');
function decodeWire(v){need(typeof v==='string'&&v.length>0&&v.length<=5464,'invalid packet size');const b=Buffer.from(v,'base64');need(b.length>0&&b.length<=4096&&b64(b)===v,'invalid packet encoding');return Uint8Array.from(b);}
async function readJson(file){const h=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW);try{const st=await h.stat();need(st.isFile()&&st.uid===process.getuid()&&(st.mode&0o077)===0&&st.size<=16384,'unsafe wallet response');return JSON.parse(await h.readFile('utf8'));}finally{await h.close();}}
async function publish(dir,name,data){const tmp=path.join(dir,`.tmp-${randomBytes(12).toString('hex')}`);try{const h=await fs.open(tmp,'wx',0o600);try{await h.writeFile(JSON.stringify(data)+'\n');await h.sync();}finally{await h.close();}await fs.link(tmp,path.join(dir,name));}finally{await fs.unlink(tmp).catch(()=>{});}}
export async function createBrowserWalletGate(directory,payer,{timeoutMs=60_000,pollMs=100}={}){
 need(typeof directory==='string'&&path.isAbsolute(directory)&&addr(payer),'private gate and wallet payer required');
 const dir=await fs.realpath(directory),st=await fs.lstat(dir);
 need(dir===directory&&st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o077)===0,'unsafe wallet gate');
 need(Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=60_000&&Number.isSafeInteger(pollMs)&&pollMs>0,'invalid review timeout');
 let index=0,last=null,busy=false;
 function fields(r,tag){
  need(r?.scope==='LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY'&&r.production==='BLOCKED'&&r.feePayer===payer&&addr(r.market)&&addr(r.signer)&&digest(r.messageSha256)&&digest(r.checkpointId),'invalid local review');
  need(Array.isArray(r.signers)&&r.signers.length===(r.operation==='genesis'&&r.step==='bind'?3:2)&&r.signers.every(addr)&&new Set(r.signers).size===r.signers.length&&r.signers[0]===payer&&r.signers.includes(r.signer),'unexpected signer set');
  need(tag===tagFor(r.step),'unexpected reviewed instruction');
  return {operation:r.operation,step:r.step,market:r.market,feePayer:payer,signers:[...r.signers],messageSha256:r.messageSha256,checkpointId:r.checkpointId,tag};
 }
 async function sign(r,tag,wire){
  need(!busy,'concurrent wallet request');busy=true;
  try{
   need(last===null||last.cosigners.size===last.expectedCosigners,'previous cosigners incomplete');
   const safe=fields(r,tag),expected=STEPS[index];need(expected&&r.operation===expected.operation&&r.step===expected.step&&r.signer===payer,'unexpected wallet step');
   need(wire instanceof Uint8Array&&wire.length>0&&wire.length<=4096,'invalid exact packet');
   const id=String(index+1).padStart(2,'0');
   const req={schema:'GHOST_V48_EXTENSION_REVIEW_1',id,...safe,wire:b64(wire)};
   await publish(dir,`request-${id}.json`,req);console.error(`GHOST_V48_EXTENSION_REVIEW_PENDING id=${id}`);
   const deadline=Date.now()+timeoutMs;
   while(Date.now()<deadline){
    let stopped=false;try{await fs.access(path.join(dir,'stop'));stopped=true;}catch(e){if(e.code!=='ENOENT')throw e;}need(!stopped,'operator stopped before signing');
    let response;try{response=await readJson(path.join(dir,`decision-${id}.json`));}catch(e){if(e.code!=='ENOENT')throw e;}
    if(response!==undefined){
     need(response.schema==='GHOST_V48_EXTENSION_DECISION_1'&&response.id===id&&response.messageSha256===safe.messageSha256&&['approve','reject'].includes(response.decision),'stale or invalid wallet response');
     need(response.decision==='approve','operator rejected exact packet');
     need(Object.keys(response).sort().join(',')==='decision,id,messageSha256,schema,signedWire','unexpected wallet response fields');
     const signed=decodeWire(response.signedWire);last={canonical:JSON.stringify(safe),cosigners:new Set(),expectedCosigners:safe.signers.length-1};index++;
     // The existing application verifies the returned message, signer slots,
     // prior signatures and Ed25519 signature independently before submission.
     return signed;
    }
    await delay(pollMs);
   }
   throw Error('GHOST V48 extension review: wallet response timed out');
  }finally{busy=false;}
 }
 function requireReviewedCosigner(r,tag){const safe=fields(r,tag);need(last&&r.signer!==payer&&JSON.stringify(safe)===last.canonical&&!last.cosigners.has(r.signer),'no matching wallet review for cosigner');last.cosigners.add(r.signer);return true;}
 return Object.freeze({sign,requireReviewedCosigner,assertComplete(){need(index===STEPS.length&&last?.cosigners.size===last?.expectedCosigners,'incomplete extension reviews');return index;}});
}
