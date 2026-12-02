/** Fresh local sender for only the first genesis publication. The parent
 * supplies public signer identities; it handles review and signatures.
 * This child never initiates a second step or reconciles/resubmits. */
import {readRestartSession} from '../../server/src/ghost-v4-private/v48-restart-session.mjs';
import {openCheckpointVault} from '../../server/src/ghost-v4-private/checkpoints.mjs';
import {openPrivateExecution} from '../../server/src/ghost-v4-private/v48-ack-loss-execution.mjs';
import {nativeMarket,addressBytes} from '../../web/src/native-v4/client.mjs';
import {bytes,decodeRecord,same} from '../../shared/src/ghost-v4/abi.mjs';
const need=(v,m)=>{if(!v)throw Error(m);};
const send=x=>new Promise((resolve,reject)=>process.send(x,e=>e?reject(e):resolve()));
process.on('disconnect',()=>process.exit(1));
try{
 need(process.argv.length===6&&typeof process.send==='function','private IPC sender required');
 const [root,id,payer,writer]=process.argv.slice(2);need(/^[a-f0-9]{64}$/.test(id)&&payer!==writer,'invalid local request');
 const s=readRestartSession(root),vault=openCheckpointVault(s.checkpointDirectory,s.keyDirectory),market=nativeMarket(s.pins,s.manifest.mint),saved=vault.restore(id);
 const prior=decodeRecord(bytes(saved.priorRecord,600));need(prior.state==='reserved'&&same(prior.roles[1].owner,addressBytes(writer)),'not the original local genesis publisher');
 const candidate={proof:bytes(saved.proofHex,1344),successor:bytes(saved.successorRecord,600),archive:{id,status:'PREPARED_NOT_FINALIZED'},scope:'LOCAL_PROVEN_NOT_SUBMITTED'};
 const signer=async review=>{
  need(review.operation==='genesis'&&review.step==='open'&&review.feePayer===payer&&[payer,writer].includes(review.signer),'genesis open only');
  const response=new Promise((resolve,reject)=>{process.once('message',m=>{try{need(m?.kind==='signed'&&m.wire instanceof Uint8Array&&m.wire.length<=4096,'invalid parent signer reply');resolve(m.wire);}catch(e){reject(e);}});});
  await send({kind:'sign',review});return response;
 };
 const driver=await openPrivateExecution({vault,pins:s.pins,market,candidate,writer:addressBytes(writer),feePayer:payer,deployment:s.manifest.deployment,journalDirectory:s.journalDirectory,signer});
 need(driver.operation==='genesis','not genesis');const result=await driver.advance();
 need(result.state==='OUTCOME_UNKNOWN_DO_NOT_RESUBMIT'&&driver.faultState().attempts===1&&driver.faultState().discarded===true,'expected exactly one deliberately lost acknowledgement');
 await send({kind:'sent',result});
 // Deliberately idle until parent kills this process. No finalize or retry.
 setInterval(()=>{},1000);
}catch{process.exitCode=1;process.disconnect?.();}
