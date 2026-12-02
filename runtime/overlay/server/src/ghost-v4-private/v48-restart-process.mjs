/** Independent local recovery worker; never retries transaction submission.
 * Call after the execution driver has returned and released its journal lock.
 * No signing material or decrypted checkpoint crosses this subprocess pipe. */
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const entry=fileURLToPath(new URL('../../../ops/ghost-v48/recover-local.mjs',import.meta.url));
const need=(v,m)=>{if(!v)throw Error('GHOST V48 restart process: '+m);};
const states=new Set(['NO_PENDING_INTENT','OUTCOME_UNKNOWN_DO_NOT_RESUBMIT','FINALIZED_LOCAL_REJECTED_REVIEW_REQUIRED','FINALIZED_LOCAL_STATE_MISMATCH_REVIEW_REQUIRED','FINALIZED_LOCAL_MATCHED_RECORDED','FINALIZED_LOCAL_MATCHED_NOT_RECORDED','JOURNAL_LOCKED_REVIEW_REQUIRED']);
const sig=/^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const steps=new Set(['open','append-0','append-640','append-1280','seal','bind','settle']);
export function checkRestartReport(report,{recordFinalized}){
 need(typeof recordFinalized==='boolean'&&report&&typeof report==='object'&&!Array.isArray(report)&&states.has(report.state)&&report.resubmit===false&&report.production==='BLOCKED','invalid worker report');
 const bare=['NO_PENDING_INTENT','JOURNAL_LOCKED_REVIEW_REQUIRED'].includes(report.state);
 const slot=!bare&&report.state!=='OUTCOME_UNKNOWN_DO_NOT_RESUBMIT';
 const expected=['state','production','resubmit',...(!bare?['operation','step','signature']:[]),...(slot?['slot']:[])];
 need(Object.keys(report).sort().join(',')===expected.sort().join(','),'unexpected worker report fields');
 if(!bare)need(sig.test(report.signature)&&steps.has(report.step)&&['genesis','buy'].includes(report.operation)&&!(report.step==='bind'&&report.operation!=='genesis')&&!(report.step==='settle'&&report.operation!=='buy'),'invalid worker receipt identity');
 if(slot)need(Number.isSafeInteger(report.slot)&&report.slot>=0,'invalid receipt slot');
 need(!(report.state==='FINALIZED_LOCAL_MATCHED_RECORDED'&&!recordFinalized)&&!(report.state==='FINALIZED_LOCAL_MATCHED_NOT_RECORDED'&&recordFinalized),'unexpected worker reconciliation mode');
 return Object.freeze({...report});
}
export function recoverInFreshProcess({root,candidateId,recordFinalized=false,timeoutMs=120000}){
 need(typeof root==='string'&&root.startsWith('/')&&/^[a-f0-9]{64}$/.test(candidateId)&&typeof recordFinalized==='boolean'&&Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=120000,'invalid local recovery request');
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[entry,root,candidateId,recordFinalized?'record':'inspect'],{stdio:['ignore','pipe','ignore'],env:{HOME:process.env.HOME??'/nonexistent',LANG:'C.UTF-8',LC_ALL:'C'},windowsHide:true});
  let out=Buffer.alloc(0),settled=false,stopped=false;
  const end=(error,result)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(result);};
  const stop=()=>{stopped=true;child.kill('SIGKILL');};
  const timer=setTimeout(stop,timeoutMs);
  child.stdout.on('data',chunk=>{if(stopped)return;if(out.length+chunk.length>4096){stop();return;}out=Buffer.concat([out,chunk]);});
  child.on('error',()=>end(Error('GHOST V48 restart process: unable to start recovery worker')));
  child.on('close',(code,signal)=>{if(stopped||code!==0||signal){end(Error('GHOST V48 restart process: recovery worker stopped; preserve intent, do not resend'));return;}try{end(null,checkRestartReport(JSON.parse(out.toString('utf8')),{recordFinalized}));}catch(e){end(e);}});
 });
}
