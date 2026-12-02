/** Bind the SDK funding sequence to the pinned local ledger. Test bootstrap
 * remains responsible for creating the fresh mint, starting its authorized
 * registry writer, funding disposable public roles, and independently
 * verifying current Merkle paths. No public API or production deployment. */
import {FIXED_SCOPE} from './v48-local-plan.mjs';
import {makeLocalFundingSubmission} from './v48-funding-submission.mjs';
import {checkFixtureFundingBalances} from './v48-atomic-funding.mjs';
import {localRpc,validateDeployment,assertDeployment} from './local-rpc.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 local funding operator: '+m);};
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export async function readFinalizedFundingAccounts(rpc,addresses,minSlot=0){
 need(Array.isArray(addresses)&&addresses.length>0&&addresses.length<=4&&new Set(addresses).size===addresses.length&&Number.isSafeInteger(minSlot)&&minSlot>=0,'invalid snapshot request');
 const r=await rpc('getMultipleAccounts',[addresses,{encoding:'base64',commitment:'finalized',minContextSlot:minSlot}]);
 need(Number.isSafeInteger(r?.context?.slot)&&r.context.slot>=minSlot&&Array.isArray(r.value)&&r.value.length===addresses.length,'stale or incomplete finalized snapshot');
 return {slot:r.context.slot,accounts:r.value.map((a,i)=>{
  if(a===null)return null;
  need(typeof a?.owner==='string'&&typeof a.executable==='boolean'&&Number.isSafeInteger(a.lamports)&&a.lamports>=0&&Array.isArray(a.data)&&a.data.length===2&&a.data[1]==='base64'&&typeof a.data[0]==='string'&&a.data[0].length<=8192,'invalid finalized account');
  const data=Buffer.from(a.data[0],'base64');need(data.toString('base64')===a.data[0],'noncanonical finalized account');return {address:addresses[i],owner:a.owner,executable:a.executable,lamports:a.lamports,data};
 })};
}
export async function makeLocalFundingOperator({scope,fixture,deployment,source,vault,funder,journalDirectory,signFunder,fundFreshRoles,verifyCurrentMembership}){
 need(scope===FIXED_SCOPE&&fixture?.scope===FIXED_SCOPE&&typeof fundFreshRoles==='function'&&typeof verifyCurrentMembership==='function'&&process.env.ZOLANA_RING_SURFPOOL_FIXTURE==='1'&&process.env.ZOLANA_LOCALNET_URL==='http://127.0.0.1:23899','trusted local bootstrap capabilities required');
 const {PublicKey}=await import('@solana/web3.js');
 const encodeAddress=b=>new PublicKey(b).toBase58(),decodeAddress=a=>new PublicKey(a).toBytes(),ring=encodeAddress(fixture.market.ring),mint=encodeAddress(fixture.market.mint),app=encodeAddress(fixture.market.app),market=encodeAddress(fixture.market.market),rpc=localRpc(),d=validateDeployment(deployment,{ring,encodeAddress,decodeAddress});
 const live=()=>assertDeployment(rpc,d,{encodeAddress,commitment:'finalized'});
 const snapshot=async(minSlot=0)=>{await live();const {slot,accounts:[m,s,v,r]}=await readFinalizedFundingAccounts(rpc,[mint,source,vault,market],minSlot);return {commitment:'finalized',slot,mint:m,source:s,vault:v,market:r};};
 function assertReserved(a){need(a?.owner===app&&!a.executable,'reservation missing or wrong owner');fixture.assertReserved(a.data);}
 function assertPristine(a){
  need(a.mint?.owner===TOKEN&&a.source?.owner===TOKEN&&a.vault?.owner===TOKEN&&[a.mint,a.source,a.vault].every(x=>!x.executable),'missing pristine token accounts');
  const m=a.mint.data,s=a.source.data,v=a.vault.data;
  need(m.length===82&&s.length===165&&v.length===165&&m.readUInt32LE(0)===1&&m.subarray(4,36).equals(Buffer.from(decodeAddress(funder)))&&m.readBigUInt64LE(36)===0n&&m[44]===6&&m[45]===1&&m.readUInt32LE(46)===0,'mint not pristine');
  for(const x of [s,v])need(x.subarray(0,32).equals(Buffer.from(decodeAddress(mint)))&&x.readBigUInt64LE(64)===0n&&x[108]===1&&x.readUInt32LE(72)===0&&x.readUInt32LE(109)===0,'token balances or account state not pristine');
  need(s.subarray(32,64).equals(Buffer.from(decodeAddress(funder))),'source authority differs');
 }
 async function assertFresh(stage){const a=await snapshot();if(stage==='reservation'){need(a.market===null,'market already reserved');assertPristine(a);}else if(stage==='base-submit'){assertReserved(a.market);assertPristine(a);}else if(stage==='quote-submit'){assertReserved(a.market);checkFixtureFundingBalances({scope,mint,source,vault,observed:a,decodeAddress});}else throw Error('unexpected funding stage');}
 const submit=await makeLocalFundingSubmission({scope,fixture,deployment:d,source,vault,funder,journalDirectory,signFunder,assertFresh});
 return Object.freeze({async fundFreshRoles(roles){need(roles===fixture.publicRoles,'fresh SDK identities required');await live();return fundFreshRoles(roles);},reserve:input=>submit.submit('reservation',input),submitBaseBatch:input=>submit.submit('base-submit',input),submitQuoteDeposit:input=>submit.submit('quote-submit',input),async observeReserved({minSlot}){const a=await snapshot(minSlot);assertReserved(a.market);return a.market.data;},observeFunding:({minSlot})=>snapshot(minSlot),async verifyCurrentMembership(input){await live();return verifyCurrentMembership(input);}});
}
