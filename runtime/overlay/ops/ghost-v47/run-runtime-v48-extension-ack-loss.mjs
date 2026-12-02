/** Single fixed synthetic integration run, called only by the isolated Rust
 * bootstrap. No HTTP listener, wallet import, public network or real funds.
 * Rust supplies fresh funded fixture roles and authenticated note openings over private pipes. TypeScript plans and proves the movement.
 * The disposable local browser wallet signs fee-payer slots; Rust retains
 * fixture cosigner keys. The installed V4.6 application builds,
 * verifies, journals, submits and reconciles every coordinator transaction. */
import fs from 'node:fs';
import {awaitFixedBuyIntent} from './browser-buy-intent-v48.mjs';
import {createBrowserWalletGate} from './browser-wallet-gate-v48.mjs';
import {interruptUncertainGenesisOpen} from '../../server/src/ghost-v4-private/v48-uncertain-sender.mjs';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {PublicKey} from '@solana/web3.js';
import {getTransactionDecoder,getTransactionEncoder,address} from '@solana/kit';
import {openLocalProofWorker} from '../../server/src/ghost-v4-private/worker-v47-fix9.mjs';
import {initializeCheckpointVault} from '../../server/src/ghost-v4-private/checkpoints.mjs';
import {proveApplicationGenesis} from '../../server/src/ghost-v4-private/flow.mjs';
import {proveLiveFixtureMovement} from '../../server/src/ghost-v4-private/v48-live-fixture-plan.mjs';
import {saveRestartSession} from '../../server/src/ghost-v4-private/v48-restart-session.mjs';
import {recoverInFreshProcess} from '../../server/src/ghost-v4-private/v48-restart-process.mjs';
import {openPrivateExecution} from '../../server/src/ghost-v4-private/execution.mjs';
import {localRpc,assertDeployment,validateDeployment,sha} from '../../server/src/ghost-v4-private/local-rpc.mjs';
import {COORDINATOR} from '../../server/src/ghost-v4-private/execution-state.mjs';
import {approvePrivateV4Step} from '../../web/src/native-v4/execution-wallet.ts';
import {withSignature} from '../../shared/src/signing.ts';
import {messageBytesOf} from '../../shared/src/tx.ts';
import {nativeMarket,addressBytes} from '../../web/src/native-v4/client.mjs';
import {bytes,hex,same,decodeRecord} from '../../shared/src/ghost-v4/abi.mjs';
import {requireMarket} from '../../shared/src/ghost-v4/instructions.mjs';
const need=(v,m)=>{if(!v)throw Error(m);};
const POOL='ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW';
const STORAGE='rnGSTosTQ9gToNQP44THEZph8xtBtuGa5FEwzhKrWjL';
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const encode=b=>new PublicKey(b).toBase58();
const tags={open:'GHLPRFO4','append-0':'GHLPRFA4','append-640':'GHLPRFA4','append-1280':'GHLPRFA4',seal:'GHLPRFS4',bind:'GHLINIT4',settle:'GHPUBL4!'};
const STEPS=['open','append-0','append-640','append-1280','seal'];
const rl=createInterface({input:process.stdin,crlfDelay:Infinity,terminal:false});const incoming=rl[Symbol.asyncIterator]();
let phase='bootstrap',step='context';
async function read(){const next=await incoming.next();need(!next.done&&next.value.length<=128*1024,'private pipe closed/oversized');return JSON.parse(next.value);}
const write=x=>new Promise((resolve,reject)=>process.stdout.write(JSON.stringify(x)+'\n',e=>e?reject(e):resolve()));
function artifact(address,file){const b=fs.readFileSync(file);need(b.length>=4&&b.length<=4*1024*1024&&b.subarray(0,4).equals(Buffer.from([127,69,76,70])),'invalid local ELF artifact');return {address,byteLength:b.length,sha256:sha(b)};}
/** Observe only the public executable-account responses that the unchanged
 * V4.6 verifier actually uses. No extra RPC reads, no changes to pins or
 * verifier inputs, no raw bytes, secrets or fixture context in diagnostics. */
async function assertDeploymentWithDiagnostics(rpc,deployment,{encodeAddress}){
 const byAddress=new Map(deployment.programs.map(p=>[p.address,p]));
 let current=null;
 const tracked=async(method,params)=>{
  const pin=method==='getAccountInfo'?byAddress.get(params[0]):undefined;
  if(pin)current={pin,program:null,programData:null};
  const result=await rpc(method,params);
  if(method==='getAccountInfo'&&current){
   if(pin)current.program=result?.value;
   else current.programData=result?.value;
  }
  return result;
 };
 try{
  await assertDeployment(tracked,deployment,{encodeAddress});
 }catch(original){
  // Diagnostics cannot convert a failure to success, including if reporting fails.
  try{
   if(current){
    const {pin,program,programData}=current;
    const name=pin.address===COORDINATOR?'coordinator':pin.address===POOL?'shielded-pool':pin.address===STORAGE?'storage':pin.address===TOKEN?'spl-token':'custom-ring';
    const accountBytes=a=>Array.isArray(a?.data)&&a.data[1]==='base64'&&typeof a.data[0]==='string'&&a.data[0].length<=4*Math.ceil((4*1024*1024+64)/3)?Buffer.from(a.data[0],'base64'):null;
    const p=accountBytes(program),pd=accountBytes(programData);
    const loader2='BPFLoader2111111111111111111111111111111111';
    const loader3='BPFLoaderUpgradeab1e11111111111111111111111';
    const code=program?.owner===loader2?p:program?.owner===loader3&&pd&&pd.length>=45?pd.subarray(45):null;
    const prefix=code&&code.length>=pin.byteLength?code.subarray(0,pin.byteLength):null;
    const tail=prefix?code.subarray(pin.byteLength):null;
    console.error('GHOST_V47_PROGRAM_PIN_DIAGNOSTIC '+JSON.stringify({name,address:pin.address,loader:program?.owner??null,executable:program?.executable??null,programAccountBytes:p?.length??null,programDataAccountBytes:pd?.length??null,programDataOwner:programData?.owner??null,expectedBytes:pin.byteLength,expectedSha256:pin.sha256,observedCodeBytes:code?.length??null,observedCodeSha256:code?sha(code):null,observedPrefixSha256:prefix?sha(prefix):null,observedElfHeader:code?code.subarray(0,4).equals(Buffer.from([127,69,76,70])):null,trailingBytes:tail?.length??null,trailingNonzeroBytes:tail?tail.reduce((n,b)=>n+Number(b!==0),0):null}));
   }else console.error('GHOST_V47_PROGRAM_PIN_DIAGNOSTIC no program account read before failure');
  }catch{console.error('GHOST_V47_PROGRAM_PIN_DIAGNOSTIC reporting unavailable');}
  throw original;
 }
 console.error(`GHOST_V47_PROGRAM_PINS_MATCHED count=${deployment.programs.length}`);
}
async function main(){
 process.umask(0o077);
 need(process.argv.length===5&&process.env.ZOLANA_RING_SURFPOOL_FIXTURE==='1'&&process.env.ZOLANA_LOCALNET_URL==='http://127.0.0.1:23899','isolated local fixture required');
 const [runtime,token,root]=process.argv.slice(2).map(p=>fs.realpathSync(p));
 need(root.startsWith(fs.realpathSync(process.env.HOME)+'/')||path.basename(root).startsWith('ghost-v47-runtime.'),'unexpected private bootstrap root');
 const ctx=await read();need(ctx.schema==='GHOST_V48_FRESH_RUST_FUNDED_TS_FIXTURE_1','unexpected fixture context');
 const reserved=bytes(ctx.marketRecord,600),rec=decodeRecord(reserved);
 need(rec.state==='reserved'&&rec.feeBps===300&&rec.identity[0].every(b=>b===0xd6)&&encode(rec.identity[1])===COORDINATOR&&encode(rec.identity[4])===POOL,'incorrect fixture');
 const ring=encode(rec.identity[8]);const payer=ctx.payer;const roles=[ctx.payer,ctx.creator,ctx.platform,ctx.traderAddress];
 need(payer===process.env.GHOST_V48_EXTENSION_PAYER,'browser fee payer differs');
 const browserGate=await createBrowserWalletGate(process.env.GHOST_V48_BROWSER_GATE,payer);
 need(new Set(roles).size===4&&roles.every(a=>encode(addressBytes(a))===a)&&same(rec.roles[1].owner,addressBytes(ctx.creator))&&same(rec.roles[2].owner,addressBytes(ctx.platform)),'fixture role mismatch');
 const pins={domain:rec.identity[0],coordinator:addressBytes(COORDINATOR),ring:addressBytes(ring),pool:addressBytes(POOL),genesisVkHash:bytes(sha(fs.readFileSync(path.join(runtime,'keys/genesis.vk'))),32),transitionVkHash:bytes(sha(fs.readFileSync(path.join(runtime,'keys/transition.vk'))),32)};
 const market=nativeMarket(pins,encode(rec.identity[3]));requireMarket(pins,market,reserved);
 need(encode(market.tree(ctx.base.treeId))===ctx.tree,'tree differs');
 const upstream=path.join(root,'upstream'),rpc=localRpc();step='program-pins';
 // The fresh ledger is created by the trusted local Rust bootstrap; its
 // genesis hash comes from that loopback instance, not independent RPC auth.
 // Program code pins come from retained local artifacts, never RPC bytes.
 const deployment={scope:'LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY',genesisHash:await rpc('getGenesisHash',[]),programs:[artifact(COORDINATOR,path.join(upstream,'target/deploy/ghost_local_v4_funded_activation.so')),artifact(POOL,path.join(upstream,'zolana/target/deploy/shielded_pool_program.so')),artifact(STORAGE,path.join(upstream,'target/deploy/storage_program.so')),artifact(TOKEN,token),artifact(ring,path.join(upstream,'target/deploy/custom_ring_program.so'))]};
 validateDeployment(deployment,{ring,encodeAddress:encode,decodeAddress:addressBytes});await assertDeploymentWithDiagnostics(rpc,deployment,{encodeAddress:encode});
 const privateRoot=fs.mkdtempSync(path.join(root,'application-runtime.'));const keyDir=fs.mkdtempSync(path.join(root,'application-keys.'));const checkpointDir=path.join(privateRoot,'checkpoints'),journalDirectory=path.join(privateRoot,'journal');fs.mkdirSync(checkpointDir,{mode:0o700});fs.mkdirSync(journalDirectory,{mode:0o700});
 const vault=initializeCheckpointVault(checkpointDir,keyDir),worker=openLocalProofWorker(runtime);
 saveRestartSession({root,stateDirectory:privateRoot,keyDirectory:keyDir,pins,mint:encode(rec.identity[3]),deployment});
 console.error('GHOST_V48_RESTART_SESSION_SAVED_LOCAL_ONLY');
 const fixtureAccounts=new Map(roles.map(a=>[a,{address:a,publicKey:addressBytes(a),chains:['solana:localnet'],features:['solana:signTransaction']}]));
 // The chosen disposable browser wallet is the fee payer; remaining
 // signatures come from Rust-owned synthetic roles. No personal wallet.
 async function signer(review){
  need(review.operation===phase&&review.step===step&&review.market===encode(market.market)&&review.feePayer===payer&&review.production==='BLOCKED'&&roles.includes(review.signer),'unexpected synthetic review');
  const account=fixtureAccounts.get(review.signer);const wallet={accounts:[account],features:{'solana:signTransaction':{supportedTransactionVersions:[1],async signTransaction(input){
   need(input.account===account&&input.chain==='solana:localnet','wrong fixture signer chain');
   const t=getTransactionDecoder().decode(input.transaction);const message=messageBytesOf(t);need(sha(message)===review.messageSha256,'review message digest differs');
   if(review.signer===payer){const signedTransaction=await browserGate.sign(review,tags[step],input.transaction);return [{signedTransaction}];}
   await write({kind:'sign',operation:review.operation,step:review.step,signer:review.signer,message:hex(message),messageSha256:review.messageSha256});const answer=await read();need(answer.kind==='signature','fixture signature response absent');
   return [{signedTransaction:new Uint8Array(getTransactionEncoder().encode(withSignature(t,address(review.signer),bytes(answer.signature,64))))}];
  }}}};
  return approvePrivateV4Step({wallet,account,review,confirm:async(r,decoded)=>{const tag=new TextDecoder().decode(decoded.instructions[0]?.data?.subarray(0,8));return r.operation===phase&&r.step===step&&decoded.version===1&&decoded.feePayer===payer&&decoded.instructions.length===1&&decoded.instructions[0].programAddress===COORDINATOR&&tag===tags[step]&&(r.signer===payer||browserGate.requireReviewedCosigner(r,tag));}});
 }
 const common={vault,pins,market,feePayer:payer,deployment,journalDirectory,signer};
 const receipts=[];let liveRecoveryReads=0,interruptedSenderMatches=0;
 async function run(candidate,writer,last){
  let driver=await openPrivateExecution({...common,candidate,writer:addressBytes(writer)});need(driver.operation===phase,'driver operation mismatch');
  for(const name of [...STEPS,last]){
   step=name;const interrupt=phase==='genesis'&&name==='open';
   const sent=interrupt?await interruptUncertainGenesisOpen({root,candidateId:candidate.archive.id,payer,writer,signer}):await driver.advance();
   if(interrupt){need(sent.state==='OUTCOME_UNKNOWN_DO_NOT_RESUBMIT','missing deliberately lost acknowledgement');console.error('GHOST_V48_GENESIS_SENDER_TERMINATED_AFTER_SEND');console.error('GHOST_V48_LOST_ACK_OUTCOME_UNKNOWN PASS');}
   need(['SUBMITTED_NOT_FINALIZED','OUTCOME_UNKNOWN_DO_NOT_RESUBMIT'].includes(sent.state)&&typeof sent.signature==='string','step did not submit once');
   // Discard the driver and reopen the encrypted candidate and journal in the
   // recovery library. Actual finalized reads only; no resend/re-sign.
   driver=null;const deadline=Date.now()+90_000;let finalized;
   do{finalized=await recoverInFreshProcess({root,candidateId:candidate.archive.id,recordFinalized:true});if(finalized?.state==='OUTCOME_UNKNOWN_DO_NOT_RESUBMIT')await delay(400);else break;}while(Date.now()<deadline);
   need(finalized?.state==='FINALIZED_LOCAL_MATCHED_RECORDED'&&finalized.step===name&&finalized.signature===sent.signature,'recovery receipt not matched');
   if(interrupt){interruptedSenderMatches++;console.error('GHOST_V48_INTERRUPTED_SENDER_RECOVERED PASS');console.error('GHOST_V48_LOST_ACK_FINALIZED_MATCH PASS');}
   liveRecoveryReads++;console.error('GHOST_V48_LIVE_JOURNAL_REOPEN_MATCHED count='+liveRecoveryReads);
   console.error('GHOST_V48_INDEPENDENT_RECOVERY_WORKER_MATCHED count='+liveRecoveryReads);
   driver=await openPrivateExecution({...common,candidate,writer:addressBytes(writer)});
   receipts.push({operation:phase,step:name,signature:sent.signature,slot:finalized.slot});
   console.error(`GHOST_V47_FINALIZED operation=${phase} step=${name} signature=${sent.signature}`);
  }
  step='reopen';const opened=await driver.advance();need(opened.state==='LOCAL_CHECKPOINT_REOPENED'&&opened.checkpointId===candidate.archive.id,'finalized checkpoint not reopened');return vault.restore(opened.checkpointId);
 }
 phase='genesis';step='proof';const genesis=await proveApplicationGenesis({worker,vault,pins,market,marketRecord:reserved,base:ctx.base,membership:ctx.membership,writer:addressBytes(ctx.creator)});
 console.error('GHOST_V47_REAL_GENESIS_PROOF_GENERATED');const bound=await run(genesis,ctx.creator,'bind');
 phase='buy';step='explicit-buy-intent';await awaitFixedBuyIntent(process.env.GHOST_V48_BROWSER_GATE,payer,encode(market.market));
 step='typescript-plan-and-proof';
 const pending=bytes(bound.successorRecord,600),checkpoint=bound.checkpoint;
 const {candidate,verification}=await proveLiveFixtureMovement({ctx,worker,vault,pins,market,marketRecord:pending,checkpoint,treeId:ctx.base.treeId,deployment});
 console.error('GHOST_V47_REAL_TRANSITION_PROOF_GENERATED');const final=await run(candidate,ctx.traderAddress,'settle');
 const state=final.checkpoint.state;need(state.version==='1'&&state.quote==='97000000'&&state.creatorDue==='900000'&&state.platformDue==='2100000'&&state.base==='996776345306117','recovered final economics differ');
 need(interruptedSenderMatches===1&&liveRecoveryReads===12&&receipts.length===12&&new Set(receipts.map(r=>r.signature)).size===12,'incomplete finalized/recovered steps');
 const record=decodeRecord(bytes(final.successorRecord,600));
 const browserReviews=browserGate.assertComplete();
 await write({kind:'result',result:{result:'PASSED_LOCAL_V48_EXTENSION_RUNTIME',scope:'FIXED_SYNTHETIC_LOCAL_GENESIS_AND_FIRST_BUY',proofsGeneratedAndVerified:2,finalizedCoordinatorTransactions:12,version:'1',tokensRaw:'3223654693883',principalLamports:'97000000',feeLamports:'3000000',creatorDue:state.creatorDue,platformDue:state.platformDue,head:hex(record.head),receipts,typescriptNativePlanGeneration:'EXERCISED_PINNED_TYPESCRIPT_SDK',nativePlannerProof:'EXERCISED_PINNED_TYPESCRIPT_SDK',fundingEnrollment:'RUST_BOOTSTRAP_FRESH_SYNTHETIC_ROLES',liveRecoveryReads,independentRecoveryReads:liveRecoveryReads,interruptedBrowserRecovery:'GENESIS_SENDER_ACK_DISCARDED_SIGKILL_RECOVERED',uncertainSendRecovery:'DISCARDED_LOCAL_ACK_FINALIZED_EXACT_WIRE_NO_RESUBMIT',interruptedSenderMatches,legacyEmberButtons:'UNCHANGED',browserWallet:'EXERCISED_LOCAL_V1_FEE_PAYER',browserWalletSignatures:browserReviews,explicitCreateAndBuy:true,executionPayer:payer,browserReview:'EXPLICIT_LOCAL_V1_WALLET_SIGNATURES',browserReviews,permanentLiquidityLock:'NOT_ESTABLISHED',production:'BLOCKED',release:'BLOCKED'},verification});
}
try{await main();}catch(e){console.error(`GHOST_V47_RUNTIME_STOPPED phase=${phase} step=${step}. No release authorization; preserve private runtime records.`);if(e instanceof Error)console.error('GHOST_V48_FAILURE_CLASS '+(/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(e.name)?e.name:'Error')); process.exitCode=1;}finally{rl.close();process.stdin.pause();}
