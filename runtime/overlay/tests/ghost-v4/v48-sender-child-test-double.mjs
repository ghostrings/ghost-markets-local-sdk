import {openExecutionJournal} from '../../server/src/ghost-v4-private/execution-journal.mjs';
const [dir,mode]=process.argv.slice(2),market='a'.repeat(64),s1='B'.repeat(44),s2='C'.repeat(44);
if(mode==='early')process.exit(2);
for(const s of [s1,mode==='duplicate'?s1:s2]){
 const p=new Promise(resolve=>process.once('message',resolve));process.send({kind:'sign',review:{operation:'genesis',step:'open',signer:s,wire:Uint8Array.of(1,2,3)}});const r=await p;if(r.kind!=='signed'||!(r.wire instanceof Uint8Array))process.exit(3);
}
const intent={schema:'GHOST_LOCAL_V4_EXECUTION_INTENT_1',market,candidateId:'b'.repeat(64),clusterGenesisHash:'D'.repeat(44),step:'open',signature:'E'.repeat(88),messageSha256:'f'.repeat(64),wireSha256:'e'.repeat(64),submittedAt:1,before:{market:'c'.repeat(64),buffer:null},after:{market:'c'.repeat(64),buffer:'d'.repeat(64)}};
await openExecutionJournal(dir).withLock(market,j=>j.reserve(intent));process.send({kind:'sent',result:{state:'SUBMITTED_NOT_FINALIZED',signature:intent.signature,step:'open'}});setInterval(()=>{},1000);
