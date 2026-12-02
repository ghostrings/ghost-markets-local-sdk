import test from 'node:test';
import assert from 'node:assert/strict';
import {reserveRecord,hex,bytes,ZERO_KEY_HEX} from '../../shared/src/ghost-v4/abi.mjs';
import {bindFundedLifecycle} from '../../server/src/ghost-v4-private/v48-sdk-lifecycle-bindings.mjs';
import {FIXED_SCOPE} from '../../server/src/ghost-v4-private/v48-local-plan.mjs';
import {FIXTURE_BASE,FIXTURE_QUOTE} from '../../server/src/ghost-v4-private/v48-fresh-fixture.mjs';
const SOL='11111111111111111111111111111111',k=n=>new Uint8Array(32).fill(n),f=n=>{const b=new Uint8Array(32);b[31]=n;return b;},encode=b=>b.every(x=>x===0)?SOL:hex(b),decode=a=>a===SOL?k(0):bytes(a,32);
function setup(){
 const market={app:k(0x4b),market:k(3),mint:k(4),pool:k(5),ring:k(9),reserve:k(10),tree:()=>k(11)},treeId=1,tree=encode(k(11)),mint=encode(market.mint),ring=encode(market.ring),payer=encode(k(12));
 const addr=(owner,pk,type='ed25519')=>({solanaAddress:()=>encode(owner),nullifierPublicKey:pk,signingPublicKey:{signatureType:()=>type,toBytes:()=>owner,confidentialViewTag:()=>owner}});
 const reserve=addr(market.reserve,bytes(ZERO_KEY_HEX,32),'pda'),creator=addr(k(21),f(21)),platform=addr(k(22),f(22)),trader=addr(k(23),f(23));
 const raw=reserveRecord({identity:[k(0xd6),market.app,market.market,market.mint,market.pool,k(6),k(7),k(8),market.ring],roles:[reserve,creator,platform].map(a=>({owner:decode(a.solanaAddress()),nullifier:a.nullifierPublicKey})),feeBps:300});
 const roles=Object.fromEntries(Object.entries({creator,platform,trader}).map(([name,a])=>[name,{curve:()=> 'ed25519',shieldedAddress:()=>a}]));
 const fixture={scope:FIXED_SCOPE,market,feePayer:encode(k(13)),reserveAddress:reserve,traderAddress:trader,publicRoles:Object.fromEntries(Object.entries({reserve,creator,platform,trader}).map(([name,a])=>[name,{address:a.solanaAddress()}])),enrollmentRoles:()=>roles,reservation:()=>({record:raw}),assertReserved:r=>assert.deepEqual(r,raw)};
 const base={kind:'base',asset:mint,amount:FIXTURE_BASE,anchor:hex(f(31)),utxo:{owner:reserve.signingPublicKey,asset:mint,amount:FIXTURE_BASE,blinding:f(15),ringProgramId:ring,data:{isEmpty:()=>true},hash:()=>f(31)}};
 const quote={kind:'quote',asset:SOL,amount:FIXTURE_QUOTE,anchor:hex(f(32))};
 const traderInput={utxo:{owner:trader.signingPublicKey,asset:SOL,amount:FIXTURE_QUOTE,blinding:f(16),ringProgramId:ring,data:{isEmpty:()=>true}},nullifierPublicKey:trader.nullifierPublicKey,treeId,isDummy:()=>false,isAddress:()=>false,isCompact:()=>false,hash:()=>f(32),nullifier:()=>f(34)};
 const membership={state:'CURRENT_FINALIZED_MEMBERSHIP_VERIFIED',tree,treeId,slot:21,anchors:[base.anchor,quote.anchor],proofs:[base,quote].map((x,i)=>({anchor:x.anchor,root:hex(f(35)),count:'4',position:String(i+1),path:Array(32).fill(hex(f(36)))}))};
 const report={scope:FIXED_SCOPE,state:'SDK_FUNDING_SEQUENCE_MATCHED_LOCAL_ONLY',production:'BLOCKED',enrollments:3,fundingTransactions:2,receiptCount:3,supply:FIXTURE_BASE.toString(),quote:FIXTURE_QUOTE.toString(),mintAuthorityRevoked:true};
 return {fixture,base,quote,traderInput,membership,clients:{funding:{proofDataSource:'prover'},movement:{proofDataSource:'client'}},report,tree,treeId,mint,ring,payer,encodeAddress:encode,decodeAddress:decode};
}
// Deliberate SDK-shaped doubles. Actual proof/membership and wallet execution
// are required by the local runtime and not established by these tests.
test('same funded custody yields genesis opening and exact trader input',()=>{const a=setup(),b=bindFundedLifecycle(a);assert.equal(b.market,a.fixture.market);assert.equal(b.baseOpening.anchor,a.base.anchor);assert.equal(b.traderOpening.anchor,a.quote.anchor);assert.equal(b.genesisMembership.path.length,32);assert.equal(b.roles.trader,a.fixture.enrollmentRoles().trader);});
test('funding-only or incomplete report cannot enter settlement',()=>{for(const r of [{state:'PREPARED'},{enrollments:2},{fundingTransactions:1},{mintAuthorityRevoked:false},{production:'AUTHORIZED'}]){const a=setup();Object.assign(a.report,r);assert.throws(()=>bindFundedLifecycle(a));}});
test('reject reused fee payer and changed SDK owner',()=>{const a=setup();a.payer=a.fixture.feePayer;assert.throws(()=>bindFundedLifecycle(a),/distinct/);const b=setup();b.fixture.publicRoles.trader.address=b.fixture.publicRoles.creator.address;assert.throws(()=>bindFundedLifecycle(b));});
test('require distinct prover and client proof contexts',()=>{const a=setup();a.clients.movement=a.clients.funding;assert.throws(()=>bindFundedLifecycle(a),/separate/);});
test('reject mismatched reserve opening or trader deposit',()=>{for(const change of [a=>a.base.utxo.hash=()=>f(2),a=>a.traderInput.hash=()=>f(3),a=>a.traderInput.utxo.amount=1n,a=>a.traderInput.nullifierPublicKey=f(2)]){const a=setup();change(a);assert.throws(()=>bindFundedLifecycle(a));}});
test('reject mismatched or incomplete finalized paths',()=>{for(const change of [a=>a.membership.proofs[1].root=hex(f(2)),a=>a.membership.proofs[1].path.pop(),a=>a.membership.proofs[1].position='4',a=>a.membership.proofs[1].position='1',a=>a.membership.anchors.reverse()]){const a=setup();change(a);assert.throws(()=>bindFundedLifecycle(a));}});
