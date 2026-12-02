/** Local-only recovery subprocess. It cannot sign, prove, send, retry, remove
 * locks, or recover an unknown transaction by assumption. */
import {recoverPersistedV48Intent} from '../../server/src/ghost-v4-private/v48-restart-session.mjs';
process.umask(0o077);
try{
 const [root,candidateId,mode,...rest]=process.argv.slice(2);
 if(rest.length||!['inspect','record'].includes(mode))throw Error('explicit inspect or record mode required');
 const report=await recoverPersistedV48Intent({root,candidateId,recordFinalized:mode==='record'});
 if(report?.production!=='BLOCKED'||report?.resubmit!==false)throw Error('invalid recovery result');
 process.stdout.write(JSON.stringify(report)+'\n');
}catch(e){console.error('GHOST_V48_RESTART_RECOVERY_STOPPED '+(e?.name==='Error'?'Error':'RuntimeError')+'; no resend; preserve local records.');process.exitCode=1;}
