/** One explicit fixed synthetic buy after the genesis receipt. No arbitrary
 * trade amount, recipient, RPC, request for a signature, or submission. */
import fs from 'node:fs/promises';import {constants} from 'node:fs';import path from 'node:path';import {setTimeout as delay} from 'node:timers/promises';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 buy intent: '+m);};
export async function awaitFixedBuyIntent(directory,payer,market,{timeoutMs=120000,pollMs=150}={}){
 const dir=await fs.realpath(directory);const st=await fs.lstat(dir);need(dir===directory&&st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o077)===0,'unsafe gate');
 need(Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=120000&&Number.isSafeInteger(pollMs)&&pollMs>0,'invalid timeout');
 const end=Date.now()+timeoutMs;console.error('GHOST_V48_FIXED_BUY_INTENT_PENDING');
 while(Date.now()<end){
  let stop=false;try{await fs.access(path.join(dir,'stop'));stop=true;}catch(e){if(e.code!=='ENOENT')throw e;}need(!stop,'operator stopped before trade');
  let h;try{h=await fs.open(path.join(dir,'buy-intent.json'),constants.O_RDONLY|constants.O_NOFOLLOW);}catch(e){if(e.code!=='ENOENT')throw e;}
  if(h){try{const st=await h.stat();need(st.isFile()&&st.uid===process.getuid()&&(st.mode&0o077)===0&&st.size<=1024,'unsafe intent');const r=JSON.parse(await h.readFile('utf8'));need(r?.schema==='GHOST_V48_FIXED_BUY_INTENT_1'&&r.payer===payer&&r.market===market&&r.amountLamports==='100000000'&&Object.keys(r).sort().join(',')==='amountLamports,market,payer,schema','fixed buy intent differs');console.error('GHOST_V48_FIXED_BUY_INTENT_ACCEPTED');return true;}finally{await h.close();}}
  await delay(pollMs);
 }
 throw Error('GHOST V48 buy intent timed out; no buy was prepared');
}
