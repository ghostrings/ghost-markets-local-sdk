/** Local-only genesis-open sender boundary. The original sender is terminated
 * after advance has returned (the durable intent exists and lock is released)
 * and before any reconciliation. No recovery path may sign or resend. */
import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const entry=fileURLToPath(new URL('../../../ops/ghost-v48/extension-sender.mjs',import.meta.url));
const need=(v,m)=>{if(!v)throw Error('GHOST V48 sender: '+m);};
const addr=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/,sig=/^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
/** Testable IPC boundary; the only production caller fixes the child script. */
export function runInterruptedSender({script,args,signer,timeoutMs=150_000,execArgv=[]}){
 need(typeof signer==='function'&&Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=180_000,'invalid local sender configuration');
 return new Promise((resolve,reject)=>{
  const child=fork(script,args,{execArgv,serialization:'advanced',stdio:['ignore','ignore','ignore','ipc'],env:{HOME:process.env.HOME??'/nonexistent',LANG:'C.UTF-8',LC_ALL:'C'},windowsHide:true});
  let result=null,failed=false,finished=false,busy=false,seen=new Set();
  const stop=()=>{failed=true;child.kill('SIGKILL');};
  const timer=setTimeout(stop,timeoutMs);
  function finish(error,out){if(finished)return;finished=true;clearTimeout(timer);error?reject(error):resolve(out);}
  child.on('message',async message=>{
   try{
    need(!failed&&result===null&&message&&typeof message==='object','unexpected sender message');
    if(message.kind==='sign'){
     const r=message.review;need(!busy&&r?.operation==='genesis'&&r.step==='open'&&addr.test(r.signer)&&r.wire instanceof Uint8Array&&r.wire.length>0&&r.wire.length<=4096&&!seen.has(r.signer)&&seen.size<2,'invalid local signer request');
     seen.add(r.signer);busy=true;const signed=await signer(r);need(!failed&&signed instanceof Uint8Array&&signed.length>0&&signed.length<=4096,'invalid signer return');
     busy=false;child.send({kind:'signed',wire:signed},err=>{if(err)stop();});return;
    }
    need(!busy&&message.kind==='sent'&&seen.size===2,'incomplete sender boundary');const r=message.result;
    need(r&&['SUBMITTED_NOT_FINALIZED','OUTCOME_UNKNOWN_DO_NOT_RESUBMIT'].includes(r.state)&&sig.test(r.signature)&&(r.step===undefined||r.step==='open'),'invalid submitted intent result');
    result=Object.freeze({state:r.state,signature:r.signature,step:'open'});
    // Deliberate SIGKILL, not a graceful exit. The child has returned from
    // advance and is idle: no journal lock deletion or inferred finality.
    need(child.kill('SIGKILL'),'unable to terminate sender');
   }catch{stop();}
  });
  child.on('error',()=>{failed=true;finish(Error('GHOST V48 sender: subprocess failed; preserve journal'));});
  child.on('exit',(code,signal)=>{if(failed||result===null||code!==null||signal!=='SIGKILL'){finish(Error('GHOST V48 sender: interrupted or invalid result; preserve journal, do not resend'));return;}finish(null,result);});
 });
}
export function interruptGenesisOpen({root,candidateId,payer,writer,signer}){
 need(typeof root==='string'&&root.startsWith('/')&&/^[a-f0-9]{64}$/.test(candidateId)&&addr.test(payer)&&addr.test(writer)&&payer!==writer,'fixed genesis sender required');
 return runInterruptedSender({script:entry,args:[root,candidateId,payer,writer],signer,execArgv:['--import','tsx']});
}
