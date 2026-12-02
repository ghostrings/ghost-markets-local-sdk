/** Assemble the same three-instruction synthetic funding batch as the
 * reviewed Rust fixture. No transaction compiler, signer, or sender here.
 * Account observations must come from the pinned finalized local ledger. */
import {same,hex} from '../../../shared/src/ghost-v4/abi.mjs';
import {FIXED_SCOPE} from './v48-local-plan.mjs';
import {FIXTURE_BASE} from './v48-fresh-fixture.mjs';
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 atomic funding: '+m);};
const scope='LOCAL_SDK_FUNDING_PREPARATION_ONLY';
const u64=(b,at)=>Buffer.from(b).readBigUInt64LE(at);
const u32=(b,at)=>Buffer.from(b).readUInt32LE(at);
function tokenData(account,address,size){
 need(account?.address===address&&account.owner===TOKEN&&account.executable===false&&account.data instanceof Uint8Array&&account.data.length===size,'unexpected SPL account');return Uint8Array.from(account.data);
}
function snapshotInstruction(ix){return {programAddress:ix.programAddress,accounts:ix.accounts.map(a=>Object.freeze({address:a.address,role:a.role})),data:Uint8Array.from(ix.data)};}
export function buildFixtureAtomicFundingBatch({scope:requested,fixture,deposit,mint,source,vault,funder,ring,observed,decodeAddress,encodeAddress}){
 need(requested===FIXED_SCOPE&&fixture?.scope===FIXED_SCOPE&&deposit?.scope===scope&&deposit.status==='PROVEN_DEPOSIT_NOT_SUBMITTED'&&deposit.kind==='base'&&deposit.amount===FIXTURE_BASE&&deposit.asset===mint,'reviewed fixed local reserve deposit required');
 const canon=a=>typeof a==='string'&&encodeAddress(decodeAddress(a))===a;
 need([mint,source,vault,funder,ring].every(canon)&&new Set([mint,source,vault,funder,ring]).size===5&&encodeAddress(fixture.market.mint)===mint&&encodeAddress(fixture.market.ring)===ring,'unexpected funding account identity');
 need(observed?.commitment==='finalized'&&Number.isSafeInteger(observed.slot)&&observed.slot>=0,'finalized funding observation required');
 const m=tokenData(observed.mint,mint,82),s=tokenData(observed.source,source,165),v=tokenData(observed.vault,vault,165),mintBytes=decodeAddress(mint),payer=decodeAddress(funder);
 need(u32(m,0)===1&&same(m.subarray(4,36),payer)&&u64(m,36)===0n&&m[44]===6&&m[45]===1&&u32(m,46)===0,'mint must be pristine, initialized, and controlled by the local funder');
 for(const a of [s,v])need(same(a.subarray(0,32),mintBytes)&&u64(a,64)===0n&&a[108]===1&&u32(a,72)===0&&u32(a,109)===0,'funding token accounts must be pristine');
 need(same(s.subarray(32,64),payer),'source token account authority differs');
 const d=deposit.instruction;need(d?.programAddress===ring&&d.data instanceof Uint8Array&&d.data.length>0&&d.data.length<=4096&&Array.isArray(d.accounts)&&d.accounts.length>0&&d.accounts.length<=128,'unexpected SDK deposit instruction');
 for(const a of d.accounts)need(canon(a.address)&&[0,1,2,3].includes(a.role)&&!Object.hasOwn(a,'signer')&&(!(a.role===2||a.role===3)||a.address===funder),'unexpected deposit account role');
 need(d.accounts.some(a=>a.address===source&&a.role===1)&&d.accounts.some(a=>a.address===vault&&a.role===1)&&d.accounts.some(a=>a.address===funder&&(a.role===2||a.role===3)),'deposit must debit the fresh source and credit the pinned vault');
 const mintData=Buffer.alloc(9);mintData[0]=7;mintData.writeBigUInt64LE(FIXTURE_BASE,1);
 // SPL MintTo and SetAuthority(MintTokens,None), matching the existing
 // atomic-funding fixture. Account roles are the pinned Kit enum 0/1/2/3.
 const issue={programAddress:TOKEN,accounts:[{address:mint,role:1},{address:source,role:1},{address:funder,role:2}],data:Uint8Array.from(mintData)};
 const revoke={programAddress:TOKEN,accounts:[{address:mint,role:1},{address:funder,role:2}],data:Uint8Array.of(6,0,0)};
 return Object.freeze({scope,production:'BLOCKED',status:'ATOMIC_FUNDING_BATCH_PREPARED_NOT_SUBMITTED',observedSlot:observed.slot,anchor:deposit.anchor,instructions:Object.freeze([snapshotInstruction(issue),snapshotInstruction(revoke),snapshotInstruction(d)])});
}
/** Independent balance checks after the operator's single atomic submission.
 * This does not substitute for exact transaction/receipt and Merkle membership
 * verification. No instruction or authorization is returned. */
export function checkFixtureFundingBalances({scope:requested,mint,source,vault,observed,decodeAddress}){
 need(requested===FIXED_SCOPE&&observed?.commitment==='finalized'&&Number.isSafeInteger(observed.slot)&&observed.slot>=0,'finalized local observation required');
 const m=tokenData(observed.mint,mint,82),s=tokenData(observed.source,source,165),v=tokenData(observed.vault,vault,165);
 need(u32(m,0)===0&&u64(m,36)===FIXTURE_BASE&&m[44]===6&&m[45]===1&&u32(m,46)===0,'mint authority or supply mismatch');
 need(same(s.subarray(0,32),decodeAddress(mint))&&same(v.subarray(0,32),decodeAddress(mint))&&u64(s,64)===0n&&u64(v,64)===FIXTURE_BASE&&s[108]===1&&v[108]===1,'funding token balances differ');
 return Object.freeze({scope,production:'BLOCKED',status:'FINALIZED_FUNDING_BALANCES_MATCHED_MEMBERSHIP_UNVERIFIED',slot:observed.slot,supply:FIXTURE_BASE.toString(),source:'0',vault:FIXTURE_BASE.toString(),mintAuthorityRevoked:true});
}
