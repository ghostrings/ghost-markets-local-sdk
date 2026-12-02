/** The private parent kills the sender after the application has observed
 * an unknown outcome caused by a deliberately discarded local RPC response. */
import {fileURLToPath} from 'node:url';
import {runInterruptedSender} from './v48-interrupted-sender.mjs';
const entry=fileURLToPath(new URL('../../../ops/ghost-v48/extension-ack-loss-sender.mjs',import.meta.url));
export async function interruptUncertainGenesisOpen({root,candidateId,payer,writer,signer}){
 if(typeof root!=='string'||!root.startsWith('/')||!/^ghost-v47-runtime\.[A-Za-z0-9_-]+$/.test(root.split('/').at(-1))||!(/^[a-f0-9]{64}$/.test(candidateId))||![payer,writer].every(a=>typeof a==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a))||payer===writer)throw Error('Fixed local genesis sender required');
 const result=await runInterruptedSender({script:entry,args:[root,candidateId,payer,writer],signer,execArgv:['--import','tsx']});
 if(result.state!=='OUTCOME_UNKNOWN_DO_NOT_RESUBMIT')throw Error('Missing unknown outcome; preserve journal');
 return result;
}
