/** One fresh, local-only SDK-owned funding AND settlement fixture. Public bootstrap context
 * travels over anonymous pipes. No seed export, browser endpoint or relay. */
import fs from 'node:fs';
import {runSdkOwnedSettlement} from './run-sdk-owned-settlement.mjs';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {PublicKey} from '@solana/web3.js';
import {ShieldedKeypair} from '@heliuslabs/spr/keypair';
import {withSdkOwnedLocalFunding} from '../../server/src/ghost-v4-private/v48-live-funding-coordinator.mjs';
import {pinnedLoopbackOrigin} from '../../server/src/ghost-v4-private/v48-live-enrollment-writer.mjs';
import {loadPinnedNativeSdk} from '../../server/src/ghost-v4-private/sdk.mjs';
import {readFinalizedFundingAccounts} from '../../server/src/ghost-v4-private/v48-local-funding-operator.mjs';
import {FIXED_SCOPE} from '../../server/src/ghost-v4-private/v48-local-plan.mjs';
import {localRpc,sha} from '../../server/src/ghost-v4-private/local-rpc.mjs';
import {COORDINATOR} from '../../server/src/ghost-v4-private/execution-state.mjs';
import {bytes,hex} from '../../shared/src/ghost-v4/abi.mjs';
const need=(v,m)=>{if(!v)throw Error(m);};
const POOL='ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW';
const STORAGE='rnGSTosTQ9gToNQP44THEZph8xtBtuGa5FEwzhKrWjL';
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const rl=createInterface({input:process.stdin,crlfDelay:Infinity,terminal:false}),incoming=rl[Symbol.asyncIterator]();
const write=x=>new Promise((resolve,reject)=>process.stdout.write(JSON.stringify(x)+'\n',e=>e?reject(e):resolve()));
async function read(kind){const x=await incoming.next();need(!x.done&&x.value.length<=16384,'private fixture pipe closed or oversized');const p=JSON.parse(x.value);need(p?.kind===kind,'unexpected fixture response');return p;}
const encode=b=>new PublicKey(b).toBase58(),decode=a=>new PublicKey(a).toBytes();
const canonical=a=>typeof a==='string'&&encode(decode(a))===a;
function artifact(address,file){const b=fs.readFileSync(file);need(b.length>=4&&b.length<=4*1024*1024&&b.subarray(0,4).equals(Buffer.from([127,69,76,70])),'invalid local ELF artifact');return {address,byteLength:b.length,sha256:sha(b)};}
let funder,stage='bootstrap';
try{
 need(process.argv.length===5&&process.env.ZOLANA_RING_SURFPOOL_FIXTURE==='1'&&process.env.ZOLANA_LOCALNET_URL==='http://127.0.0.1:23899','isolated local validator required');
 const [runtime,token,root]=process.argv.slice(2);for(const p of [runtime,token,root])need(path.isAbsolute(p)&&!p.startsWith('/mnt/'),'local Linux artifact paths required');
 const initial=await read('bootstrap');
 const {ring,mint,tree,treeId,registry,writer,servicePublicKey,writerOrigin,assetId,executionPayer}=initial;
 need(canonical(executionPayer)&&executionPayer===process.env.GHOST_V48_EXTENSION_PAYER&&executionPayer!==writer,'disposable local browser payer required');
 need([ring,mint,tree,registry,writer,servicePublicKey].every(canonical)&&Number.isInteger(treeId)&&treeId>=0&&treeId<=65535,'invalid trusted bootstrap identity');
 pinnedLoopbackOrigin(writerOrigin);
 const upstream=path.join(root,'upstream'),rpc=localRpc();
 const pins={domain:new Uint8Array(32).fill(0xd6),coordinator:decode(COORDINATOR),ring:decode(ring),pool:decode(POOL),genesisVkHash:bytes(sha(fs.readFileSync(path.join(runtime,'keys/genesis.vk'))),32),transitionVkHash:bytes(sha(fs.readFileSync(path.join(runtime,'keys/transition.vk'))),32)};
 const deployment={scope:FIXED_SCOPE,genesisHash:await rpc('getGenesisHash',[]),programs:[artifact(COORDINATOR,path.join(upstream,'target/deploy/ghost_local_v4_funded_activation.so')),artifact(POOL,path.join(upstream,'zolana/target/deploy/shielded_pool_program.so')),artifact(STORAGE,path.join(upstream,'target/deploy/storage_program.so')),artifact(TOKEN,token),artifact(ring,path.join(upstream,'target/deploy/custom_ring_program.so'))]};
 stage='funder';await loadPinnedNativeSdk();funder=ShieldedKeypair.generate('ed25519');const payer=funder.shieldedAddress().solanaAddress();need(canonical(payer)&&payer!==writer&&payer!==executionPayer,'distinct SDK funder required');
 await write({kind:'funder',address:payer});const {source,vault}=await read('funder-ready');need([source,vault].every(canonical)&&source!==vault,'invalid local source/vault');
 // Setup transactions are confirmed by the upstream fixture. Wait until
 // the same fresh accounts are also visible at finalized commitment.
 async function waitFinalized(addresses,predicate){
  for(let i=0;i<60;i++){
   const snapshot=await readFinalizedFundingAccounts(rpc,addresses);
   if(predicate(snapshot.accounts))return;
   await new Promise(resolve=>setTimeout(resolve,1000));
  }
  throw Error('local bootstrap not finalized; no transaction retry');
 }
 stage='funder-finality';
 await waitFinalized([executionPayer],([a])=>a?.owner==='11111111111111111111111111111111'&&a.lamports>=1_000_000_000);
 await waitFinalized([mint,source,vault,payer],([m,s,v,f])=>m?.owner===TOKEN&&m.data.length===82&&m.data.readUInt32LE(0)===1&&m.data.subarray(4,36).equals(Buffer.from(decode(payer)))&&m.data.readBigUInt64LE(36)===0n&&s?.owner===TOKEN&&s.data.length===165&&s.data.subarray(32,64).equals(Buffer.from(decode(payer)))&&s.data.readBigUInt64LE(64)===0n&&v?.owner===TOKEN&&v.data.length===165&&v.data.readBigUInt64LE(64)===0n&&f?.owner==='11111111111111111111111111111111'&&f.lamports>=1_000_000_000);
 const journalDirectory=path.join(root,'evidence','sdk-funding-journal');fs.mkdirSync(journalDirectory,{mode:0o700});
 let membershipRequest=null;
 stage='sdk-funding';
 const report=await withSdkOwnedLocalFunding({scope:FIXED_SCOPE,pins,mint,funder:payer,source,vault,treeId,deployment,expected:{registry,writer,servicePublicKey},writerOrigin,journalDirectory,
  async signFunder({scope,stage,signer,messageSha256,message}){need(scope===FIXED_SCOPE&&['reservation','base-submit'].includes(stage)&&signer===payer&&/^[a-f0-9]{64}$/.test(messageSha256)&&message instanceof Uint8Array&&message[0]===0x81&&message.length<=4096,'invalid internal synthetic funder request');return funder.sign(message);},
  async fundFreshRoles(roles){const addresses=['creator','platform','trader'].map(k=>roles[k].address);need(addresses.every(canonical)&&new Set([payer,writer,executionPayer,...addresses]).size===6,'fresh SDK roles required');await write({kind:'fund-roles',addresses});await read('roles-ready');await waitFinalized(addresses,accounts=>accounts.every(a=>a?.owner==='11111111111111111111111111111111'&&a.lamports>=1_000_000_000));},
  async verifyCurrentMembership(input){need(membershipRequest===null&&input.tree===tree&&input.treeId===treeId,'unexpected membership check');membershipRequest=input;await write({kind:'membership',...input});const r=await read('membership-result');return r.membership;}
 },async({fixture,base,quote,traderInput,membership,clients,report})=>{
  need(report.state==='SDK_FUNDING_SEQUENCE_MATCHED_LOCAL_ONLY'&&report.production==='BLOCKED'&&membershipRequest!==null,'incomplete funding result');
  const funding={...report,ring,mint,tree,treeId,market:encode(fixture.market.market),funder:payer,source,vault,registry,writer,servicePublicKey,owners:['creator','platform','trader'].map(k=>fixture.publicRoles[k].address),anchors:[base.anchor,quote.anchor],membershipSlot:membership.slot,bootstrap:'RUST_LOCAL_SETUP_ONLY',sdkFunding:'EXERCISED_PINNED_TYPESCRIPT_SDK',privateRoleKeys:'NOT_EXPORTED',settlement:'EXERCISED_SAME_SDK_CUSTODY',originalEmberRoutes:'UNCHANGED',release:'BLOCKED'};
  console.error('GHOST_V48_SDK_FUNDING_CONTINUATION_READY');stage='same-sdk-custody-settlement';
  const execution=await runSdkOwnedSettlement({fixture,base,quote,traderInput,membership,clients,report,pins,deployment,tree,treeId,mint,ring,assetId,payer:executionPayer,root,runtime});
  return {funding,...execution};
 });
 stage='result';await write({kind:'result',...report});
}catch(e){console.error('GHOST_V48_SDK_FUNDING_STOPPED stage='+stage+' reason='+String(e?.message??'refused').replace(/[\r\n]/g,' ').slice(0,240));process.exitCode=1;}
finally{funder?.destroy();rl.close();process.stdin.destroy();}
