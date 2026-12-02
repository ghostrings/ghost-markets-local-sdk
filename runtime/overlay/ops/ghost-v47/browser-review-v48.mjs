/** Local synthetic fixture review only. No signing keys, proof openings, wire,
 * arbitrary requests, network, or wallet material cross this private gate. */
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
export const STEPS = Object.freeze(['genesis','buy'].flatMap(operation =>
  ['open','append-0','append-640','append-1280','seal',operation==='genesis'?'bind':'settle'].map(step=>Object.freeze({operation,step}))));
const need=(ok,msg)=>{if(!ok)throw Error('GHOST V48 browser review: '+msg);};
const addr=s=>typeof s==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
async function readJson(file){
  const h=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW);try{const st=await h.stat();need(st.isFile()&&st.size<=4096&&st.uid===process.getuid()&&(st.mode&0o077)===0,'unsafe review file');return JSON.parse(await h.readFile('utf8'));}finally{await h.close();}
}
async function publish(dir,name,data){
  const tmp=path.join(dir,`.tmp-${randomBytes(12).toString('hex')}`);
  try{await fs.writeFile(tmp,JSON.stringify(data)+'\n',{flag:'wx',mode:0o600});await fs.link(tmp,path.join(dir,name));}finally{await fs.unlink(tmp).catch(()=>{});}
}
export async function createBrowserReviewGate(directory,{timeoutMs=60_000,pollMs=150}={}){
  need(typeof directory==='string'&&path.isAbsolute(directory),'missing private review directory');
  const dir=await fs.realpath(directory);const st=await fs.lstat(dir);
  need(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o077)===0&&dir===directory,'unsafe review directory');
  need(Number.isInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=60_000&&Number.isInteger(pollMs)&&pollMs>0,'invalid review timeout');
  let index=0,last=null,busy=false;
  async function review(r,tag){
    need(!busy,'concurrent review');busy=true;
    try{
      need(r?.scope==='LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY'&&r.production==='BLOCKED','local synthetic context required');
      need(addr(r.market)&&addr(r.feePayer)&&digest(r.messageSha256)&&addr(r.signer)&&Array.isArray(r.signers)&&r.signers.length>=2&&r.signers.length<=3&&r.signers.every(addr)&&new Set(r.signers).size===r.signers.length&&r.signers.includes(r.signer)&&r.signers.includes(r.feePayer),'invalid review identity');
      const safe={operation:r.operation,step:r.step,market:r.market,feePayer:r.feePayer,signers:[...r.signers],messageSha256:r.messageSha256,tag};
      if(last&&r.operation===last.operation&&r.step===last.step){
        need(JSON.stringify(safe)===last.canonical,'cosigner review changed');return true;
      }
      const expected=STEPS[index];need(expected&&r.operation===expected.operation&&r.step===expected.step,'unexpected review order');
      const expectedTag=r.step==='open'?'GHLPRFO4':r.step.startsWith('append-')?'GHLPRFA4':r.step==='seal'?'GHLPRFS4':r.step==='bind'?'GHLINIT4':'GHPUBL4!';
      need(tag===expectedTag,'unexpected reviewed instruction');
      const id=String(index+1).padStart(2,'0');
      const req={schema:'GHOST_V48_BROWSER_REVIEW_1',id,...safe};
      await publish(dir,`request-${id}.json`,req);
      console.error(`GHOST_V48_BROWSER_REVIEW_PENDING id=${id} operation=${r.operation} step=${r.step}`);
      const deadline=Date.now()+timeoutMs;
      while(Date.now()<deadline){
        let stop=false;try{await fs.access(path.join(dir,'stop'));stop=true;}catch(e){if(e.code!=='ENOENT')throw e;}
        need(!stop,'operator stopped before approval');
        let response;try{response=await readJson(path.join(dir,`decision-${id}.json`));}catch(e){if(e.code!=='ENOENT')throw e;}
        if(response!==undefined){
          need(response?.schema==='GHOST_V48_BROWSER_DECISION_1'&&response.id===id&&response.messageSha256===safe.messageSha256&&['approve','reject'].includes(response.decision),'decision does not match exact review');
          need(response.decision==='approve','operator rejected exact review');
          last={operation:r.operation,step:r.step,canonical:JSON.stringify(safe)};index++;
          console.error(`GHOST_V48_BROWSER_REVIEW_APPROVED id=${id}`);return true;
        }
        await delay(pollMs);
      }
      throw Error('GHOST V48 browser review: approval timed out; no resend');
    }finally{busy=false;}
  }
  return Object.freeze({review,assertComplete(){need(index===STEPS.length,'incomplete browser approvals');return index;}});
}
