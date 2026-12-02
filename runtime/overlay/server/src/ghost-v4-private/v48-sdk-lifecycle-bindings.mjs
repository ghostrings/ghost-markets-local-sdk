/** Bind the already-funded SDK custody session to the same fixed local
 * market. No new note selection, imported secret or user-provided recipient. */
import {bytes,hex,same,decodeRecord,ZERO_KEY_HEX} from '../../../shared/src/ghost-v4/abi.mjs';
import {FIXED_SCOPE} from './v48-local-plan.mjs';
import {FIXTURE_BASE,FIXTURE_QUOTE} from './v48-fresh-fixture.mjs';
import {normalizeSelected} from '../../../shared/src/ghost-v4/proof-request.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 same-custody lifecycle: '+m);};
const SOL='11111111111111111111111111111111';
export function bindFundedLifecycle({fixture,base,quote,traderInput,membership,clients,report,tree,treeId,mint,ring,payer,encodeAddress,decodeAddress}){
 need(fixture?.scope===FIXED_SCOPE&&report?.scope===FIXED_SCOPE&&report.state==='SDK_FUNDING_SEQUENCE_MATCHED_LOCAL_ONLY'&&report.production==='BLOCKED','finalized SDK funding continuation required');
 need(report.enrollments===3&&report.fundingTransactions===2&&report.receiptCount===3&&report.supply===FIXTURE_BASE.toString()&&report.quote===FIXTURE_QUOTE.toString()&&report.mintAuthorityRevoked===true,'funding report differs');
 need(clients?.funding!==clients?.movement&&clients?.funding?.proofDataSource==='prover'&&clients?.movement?.proofDataSource==='client','separate proof clients required');
 const market=fixture.market,raw=fixture.reservation().record,rec=decodeRecord(raw);
 fixture.assertReserved(raw);
 need(rec.state==='reserved'&&rec.feeBps===300&&encodeAddress(market.mint)===mint&&encodeAddress(market.ring)===ring&&encodeAddress(market.tree(treeId))===tree,'fresh market identity differs');
 const roles=fixture.enrollmentRoles(),owners=['creator','platform','trader'].map(k=>fixture.publicRoles[k].address);
 need(encodeAddress(decodeAddress(payer))===payer&&new Set([payer,fixture.feePayer,encodeAddress(market.reserve),...owners]).size===6,'distinct local custody and fee payer required');
 for(const [i,name] of ['creator','platform','trader'].entries())need(roles[name].shieldedAddress().solanaAddress()===owners[i]&&roles[name].curve()==='ed25519','SDK role identity differs');
 need(same(rec.roles[0].owner,market.reserve)&&hex(rec.roles[0].nullifier)===ZERO_KEY_HEX&&same(rec.roles[1].owner,decodeAddress(owners[0]))&&same(rec.roles[2].owner,decodeAddress(owners[1])),'reserved role binding differs');
 const u=base.utxo,a=fixture.reserveAddress;
 need(base.kind==='base'&&quote.kind==='quote'&&base.amount===FIXTURE_BASE&&quote.amount===FIXTURE_QUOTE&&base.asset===mint&&quote.asset===SOL&&base.anchor!==quote.anchor,'fixed deposit shape differs');
 need(u.amount===FIXTURE_BASE&&u.asset===mint&&u.ringProgramId===ring&&u.data.isEmpty()&&same(u.owner.toBytes(),a.signingPublicKey.toBytes())&&same(decodeAddress(a.solanaAddress()),market.reserve)&&same(a.nullifierPublicKey,rec.roles[0].nullifier),'reserve deposit identity differs');
 const opening={owner:hex(market.reserve),nullifierPublicKey:hex(a.nullifierPublicKey),asset:hex(market.mint),amount:FIXTURE_BASE.toString(),blinding:hex(bytes(hex(u.blinding),32)),treeId,anchor:hex(u.hash(a.nullifierPublicKey,treeId))};
 need(opening.anchor===base.anchor,'reserve deposit commitment differs');
 const selected=normalizeSelected(traderInput,{ring:market.ring,decodeAddress}),n=selected.note;
 need(n.anchor===quote.anchor&&n.treeId===treeId&&n.asset==='0'.repeat(64)&&n.amount===FIXTURE_QUOTE.toString()&&n.owner===hex(decodeAddress(owners[2]))&&n.nullifierPublicKey===hex(fixture.traderAddress.nullifierPublicKey),'funded trader opening differs');
 need(membership?.state==='CURRENT_FINALIZED_MEMBERSHIP_VERIFIED'&&membership.tree===tree&&membership.treeId===treeId&&Number.isSafeInteger(membership.slot)&&membership.slot>=0&&membership.anchors?.join(',')===[base.anchor,quote.anchor].join(',')&&membership.proofs?.length===2,'current deposit membership required');
 const [b,q]=membership.proofs;
 need(b.anchor===base.anchor&&q.anchor===quote.anchor&&b.root===q.root&&b.count===q.count&&b.position!==q.position,'deposit paths differ');
 for(const p of [b,q]){bytes(p.root,32);need(typeof p.count==='string'&&/^[1-9][0-9]{0,9}$/.test(p.count)&&BigInt(p.count)<=2n**32n&&typeof p.position==='string'&&/^(0|[1-9][0-9]{0,9})$/.test(p.position)&&BigInt(p.position)<BigInt(p.count)&&Array.isArray(p.path)&&p.path.length===32,'invalid membership path shape');p.path.forEach(x=>bytes(x,32));}
 return {market,raw,roles,owners,baseOpening:opening,traderOpening:n,genesisMembership:{root:b.root,count:b.count,position:b.position,path:[...b.path]}};
}
