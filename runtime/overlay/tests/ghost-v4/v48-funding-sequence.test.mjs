import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {makeFundingClients,enrollmentOwnerSigner,prepareFixtureEnrollments,confirmFixtureEnrollments,prepareFixtureDeposit,withLocalSdkFunding} from '../../server/src/ghost-v4-private/v48-sdk-funding.mjs';
import {buildFixtureAtomicFundingBatch,checkFixtureFundingBalances} from '../../server/src/ghost-v4-private/v48-atomic-funding.mjs';
import {FIXED_SCOPE} from '../../server/src/ghost-v4-private/v48-local-plan.mjs';
import {FIXTURE_BASE,FIXTURE_QUOTE} from '../../server/src/ghost-v4-private/v48-fresh-fixture.mjs';
// Actual Ed25519 signatures; SDK operations and chain observations are doubles.
const B58='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58=b=>{let n=BigInt('0x'+Buffer.from(b).toString('hex')),s='';while(n){s=B58[Number(n%58n)]+s;n/=58n;}let i=0;while(i<b.length&&b[i]===0)i++;return '1'.repeat(i)+s;};
const k=n=>new Uint8Array(32).fill(n),enc=b=>Buffer.from(b).toString('hex'),dec=s=>Uint8Array.from(Buffer.from(s,'hex'));
const field=n=>{const b=new Uint8Array(32);b[31]=n;return b;};
const SOL='11111111111111111111111111111111',TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const encode=b=>b.every(x=>x===0)?SOL:enc(b),decode=a=>a===SOL?k(0):dec(a);
const addr=n=>enc(k(n));
function owner(n){const pair=generateKeyPairSync('ed25519'),pub=Uint8Array.from(pair.publicKey.export({format:'der',type:'spki'}).subarray(-32)),a={solanaAddress:()=>enc(pub),nullifierPublicKey:k(n),signingPublicKey:{signatureType:()=> 'ed25519',toBytes:()=>pub},viewingPublicKey:{u:()=>k(n+10)}};return {curve:()=> 'ed25519',shieldedAddress:()=>a,sign:b=>Uint8Array.from(sign(null,Buffer.from(b),pair.privateKey))};}
function setup(){let finalized=false;const roles={creator:owner(1),platform:owner(2),trader:owner(3)},ring=addr(9),expected={registry:addr(10),writer:addr(11)},mint=addr(12),source=addr(13),vault=addr(14),funder=addr(15),tree=addr(16),seals=new Map(),events=[];
 const reserveAddress={solanaAddress:()=>addr(17),nullifierPublicKey:k(0),signingPublicKey:{signatureType:()=> 'pda',toBytes:()=>k(17)},viewingPublicKey:{u:()=>k(18)}};
 const fixture={scope:FIXED_SCOPE,market:{mint:k(12),ring:k(9)},publicRoles:Object.fromEntries(Object.entries(roles).map(([name,h])=>[name,{address:h.shieldedAddress().solanaAddress()}])),enrollmentRoles:()=>roles,reserveAddress,traderAddress:roles.trader.shieldedAddress()};
 const client={proofDataSource:'prover'},policy={mode:'confidential',hasPolicy:false,tracking:expected.registry,roles:{enrollmentWriter:expected.writer}};
 const ringApi={fetchRingPolicy:async()=>policy,enrollmentState:async({owner})=>finalized?seals.get(owner):undefined,LocalRingKeys:{fromKeypair:()=>({listSalt:async()=>k(25),destroy:()=>events.push('destroy')})},proveEnrollment:async({holder})=>({seal:{nullifierPk:holder.shieldedAddress().nullifierPublicKey,listTag:k(26),ephU:k(27),ciphertext:new Uint8Array(64).fill(28)},proof:new Uint8Array(192).fill(29)}),enrollmentRequest:async({ringProgramId,owner,seal,viewingU,proof})=>{seals.set(owner,{seq:0n,root:k(30),seal,viewingU});return {ring:ringProgramId,registry:expected.registry,write:{owner,change:{kind:'enroll',record:{...seal,viewingU},proof}}};},signedWrite:write=>({message:dec(write.owner)}),encodeEnrollmentWrite:write=>dec(write.owner),signEnrollment:async(s,signer)=>{const [r]=await signer.signMessages([{content:dec(s.write.owner)}]);return {ring:s.ring,write:Buffer.from(dec(s.write.owner)).toString('base64'),signature:b58(r[s.write.owner])};}};
 const args={ringApi,client,fixture,ring,expected,decodeAddress:decode,assertLive:async()=>events.push('live')};return {args,fixture,ringApi,client,policy,events,seals,roles,ring,mint,source,vault,funder,tree,finalize(){finalized=true;}};
}
import {runFundingSequence} from '../../server/src/ghost-v4-private/v48-sdk-funding-coordinator.mjs';
function tokenObservation(f,settled=false){const m=Buffer.alloc(82),s=Buffer.alloc(165),v=Buffer.alloc(165);m.writeUInt32LE(settled?0:1,0);if(!settled)Buffer.from(dec(f.funder)).copy(m,4);m.writeBigUInt64LE(settled?FIXTURE_BASE:0n,36);m[44]=6;m[45]=1;for(const a of [s,v]){Buffer.from(dec(f.mint)).copy(a);a[108]=1;}Buffer.from(dec(f.funder)).copy(s,32);v.writeBigUInt64LE(settled?FIXTURE_BASE:0n,64);const acc=(address,data)=>({address,data,owner:TOKEN,executable:false});return {commitment:'finalized',slot:1,mint:acc(f.mint,m),source:acc(f.source,s),vault:acc(f.vault,v)};}
// SDK-shaped test doubles and a simulated ledger, not cryptographic deposit or chain acceptance.
function fullSequence({failure}={}){
 const f=setup(),events=[],record=new Uint8Array(600),baseAnchor=field(88),quoteAnchor=field(89);
 // The fixture's real Ed25519 enrollment signer is retained from the existing test setup.
 f.fixture.publicRoles.reserve={address:f.reserveAddress?.solanaAddress?.()??f.fixture.reserveAddress.solanaAddress()};
 f.fixture.reservation=()=>({record});f.fixture.assertReserved=b=>assert.deepEqual(b,record);
 class NullifierKey{publicKey(){return f.fixture.traderAddress.nullifierPublicKey;}}
 const key=new NullifierKey();f.fixture.traderNullifierKey=key;
 class Utxo{constructor(i){Object.assign(this,i);}hash(){return this.anchor;}}
 const sdk={Utxo,NullifierKey,ProofInputUtxo:{fromNullifierKey(u,n,_h,t){assert.equal(n,key);return {utxo:u,nullifierPublicKey:key.publicKey(),treeId:t,isDummy:()=>false,isCompact:()=>false,isAddress:()=>false,hash:()=>u.anchor,nullifier:()=>field(90)};}}};
 f.fixture.traderAddress.signingPublicKey.confidentialViewTag=()=>f.fixture.traderAddress.signingPublicKey.toBytes();
 f.ringApi.PreparedRingDeposit={prepare:async input=>{const base=input.asset!==SOL;events.push(base?'prepare-base':'prepare-quote');const recipient=input.recipient.address,utxo=new Utxo({owner:recipient.signingPublicKey,amount:input.amount,asset:input.asset,ringProgramId:f.ring,data:{isEmpty:()=>true},blinding:k(5),anchor:base?baseAnchor:quoteAnchor});return {prove:async()=>({utxo,instruction:{programAddress:f.ring,accounts:[{address:input.feePayer,role:3},...(base?[{address:f.source,role:1},{address:f.vault,role:1}]:[])],data:Uint8Array.of(1,2,3)}}),destroy(){}};}};
 let settled=false;const result=(stage,i)=>({stage,state:'FINALIZED_LOCAL_MATCHED',signature:'234'[i].repeat(88),slot:i+1,production:'BLOCKED'});
 const operator={fundFreshRoles:async()=>{events.push('fund-roles');},reserve:async()=>{events.push('reserve');return result('reservation',0);},observeReserved:async()=>record,observeFunding:async()=>({...tokenObservation(f,settled),slot:settled?2:1}),submitBaseBatch:async()=>{events.push('submit-base');if(failure==='base')throw Error('uncertain');settled=true;return result('base-submit',1);},submitQuoteDeposit:async()=>{events.push('submit-quote');return result('quote-submit',2);},verifyCurrentMembership:async()=>{events.push('membership');return {state:'CURRENT_FINALIZED_MEMBERSHIP_VERIFIED',tree:f.tree,treeId:9,slot:3,anchors:[enc(baseAnchor),enc(quoteAnchor)],proofs:failure==='membership'?[]:[{},{}]};}};
 const args={fixture:f.fixture,sdk,ringApi:f.ringApi,clients:{funding:f.client,movement:{proofDataSource:'client'}},expected:f.args.expected,tree:f.tree,treeId:9,mint:f.mint,ring:f.ring,source:f.source,vault:f.vault,funder:f.funder,decodeAddress:decode,encodeAddress:encode,assertLive:async()=>{},writerFactory:async()=>({submitAll:async()=>{events.push('enroll');if(failure==='enroll')throw Error('unknown');f.finalize();return {state:'WRITER_ACKNOWLEDGED_THREE_NOT_FINALIZED',count:3,production:'BLOCKED'};}}),operator,use:async ({report})=>{events.push('continuation');return report;}};
 return {args,events};
}
test('funding orchestrator retains SDK custody across ordered finalized stages and membership',async()=>{const f=fullSequence();const r=await runFundingSequence(f.args);assert.equal(r.state,'SDK_FUNDING_SEQUENCE_MATCHED_LOCAL_ONLY');assert.deepEqual(f.events,['fund-roles','reserve','enroll','prepare-base','submit-base','prepare-quote','submit-quote','membership','continuation']);});
test('funding orchestrator stops before subsequent operations on uncertain enrollment or deposit',async()=>{for(const failure of ['enroll','base','membership']){const f=fullSequence({failure});await assert.rejects(runFundingSequence(f.args),/preserve local evidence/);assert.ok(!f.events.includes('continuation'));if(failure==='enroll')assert.ok(!f.events.includes('prepare-base'));if(failure==='base')assert.ok(!f.events.includes('prepare-quote'));}});
