/** Local process adapter, deliberately NOT an Express route. Private reserve
 * and wallet opening data never go through the public PrivacyCash API. */
import {spawn} from 'node:child_process';
import {realpathSync,lstatSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {checkProofResult} from '../../../shared/src/ghost-v4/proof-request.mjs';
const MAX=512*1024;
const PY=fileURLToPath(new URL('../../../ops/ghost-v47/worker-fix9-diagnostics.py',import.meta.url));
const need=(v,m)=>{if(!v)throw Error('GHOST local prover: '+m);};
const digest=b=>createHash('sha256').update(b).digest('hex');
export function openLocalProofWorker(runtime){
 const root=realpathSync(runtime),st=lstatSync(root);need(st.isDirectory()&&!st.isSymbolicLink()&&(st.mode&0o077)===0&&st.uid===process.getuid(),'runtime must be private');
 let active=false;
 async function request(body){
  need(!active,'another private proof request is running');need(body&&['genesis','transition','preview'].includes(body.kind),'unsupported request');
  const raw=Buffer.from(JSON.stringify(body));need(raw.length<=MAX,'request too large');active=true;
  try{
   const output=await new Promise((resolve,reject)=>{
    const child=spawn('python3',['-I','-B',PY,root],{stdio:['pipe','pipe','pipe'],env:{PATH:process.env.PATH||'/usr/bin:/bin',HOME:process.env.HOME||root,LANG:'C.UTF-8',LC_ALL:'C',GHOST_V47_CARGO_HOME:process.env.GHOST_V47_CARGO_HOME||'',GHOST_V47_RUSTUP_HOME:process.env.GHOST_V47_RUSTUP_HOME||'',GHOST_V47_RUSTUP_TOOLCHAIN:process.env.GHOST_V47_RUSTUP_TOOLCHAIN||'',GHOST_V47_UPSTREAM:process.env.GHOST_V47_UPSTREAM||''},detached:true});
    const chunks=[];let n=0,failed=false;
    // Forward only bounded, fixed-schema stage codes. Never forward raw stderr.
    const stageNames=new Set(['source-pin','request','private-root','worker-lock','runtime-inventory','record-validation','salt-generation','private-job','witness','witness-response','circuit-copy','dependency-layout','compiled-circuit-pin','witness-file','xark-prove','xark-verify','xark-export','export-validation','result-assembly','worker-complete','subprocess-timeout','workspace-env','workspace-env-valid','subprocess-os-error','invalid-json-response']);
    const diag=[];let diagBytes=0,diagOverflow=false;
    child.stderr.on('data',b=>{diagBytes+=b.length;if(diagBytes>8192){diagOverflow=true;return;}diag.push(b);});
    function report(){
      if(!diagOverflow){const data=Buffer.concat(diag);for(const line of data.toString('utf8').split(/\r?\n/)){
        const prefix='GHOST_V47_PROVER_STAGE ';
        if(line.startsWith(prefix)&&stageNames.has(line.slice(prefix.length)))console.error(line);
        else if(/^GHOST_V47_PROVER_PROCESS_STATUS code=-?[0-9]{1,3}$/.test(line))console.error(line);
        else if(/^GHOST_V47_PROVER_CONFIG_REFUSED (cargo-directory|rustup-directory|upstream-directory|toolchain-name|compiler-unavailable)$/.test(line))console.error(line);
      }data.fill(0);}else console.error('GHOST_V47_PROVER_DIAGNOSTICS_LIMIT');
      for(const b of diag)b.fill(0);
    }

    function stop(err){if(failed)return;failed=true;try{process.kill(-child.pid,'SIGKILL');}catch{}reject(err);}
    const timer=setTimeout(()=>stop(Error('Private proof request timed out')),body.kind==='preview'?150_000:1_900_000);
    child.on('error',()=>stop(Error('Local witness process unavailable')));child.stdin.on('error',()=>stop(Error('Local witness input refused')));
    child.stdout.on('data',b=>{n+=b.length;if(n>MAX*4){b.fill(0);stop(Error('Private result too large'));return;}chunks.push(b);});
    child.on('close',code=>{clearTimeout(timer);report();if(failed){for(const b of chunks)b.fill(0);return;}if(code!==0){for(const b of chunks)b.fill(0);reject(Error('Local proof request refused'));return;}const out=Buffer.concat(chunks);for(const b of chunks)b.fill(0);resolve(out);});
    child.stdin.end(raw,()=>raw.fill(0));
   });
   try{const r=JSON.parse(output.toString('utf8'));need(r?.kind===body.kind,'response kind differs');if(body.kind!=='preview'){checkProofResult(r,body.kind);need(digest(Buffer.from(r.proofHex,'hex'))===r.proofSha256,'proof digest differs');}return r;}finally{output.fill(0);}
  }finally{raw.fill(0);active=false;}
 }
 return Object.freeze({request});
}
