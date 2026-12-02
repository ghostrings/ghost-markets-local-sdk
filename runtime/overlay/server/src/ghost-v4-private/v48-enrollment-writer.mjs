/** Local-only SDK enrollment writer. Signed writes are forwarded, not signed
 * by this adapter. A service response is never evidence of on-chain enrollment.
 * The fixture operator supplies trusted, out-of-band service and policy pins.
 * No public URL, arbitrary write, secret import or retry is supported. */
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {FIXED_SCOPE} from './v48-local-plan.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 enrollment writer: '+m);};
const ORIGIN='http://127.0.0.1:8785';
const SCOPE='LOCAL_SDK_FUNDING_PREPARATION_ONLY';
const address=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const signature=/^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const hash=x=>createHash('sha256').update(x).digest('hex');
const canonical=r=>JSON.stringify({ring:r.ring,write:r.write,signature:r.signature});
function checkRequest(r,ring){
 need(r&&Object.keys(r).sort().join(',')==='ring,signature,write'&&r.ring===ring&&signature.test(r.signature)&&typeof r.write==='string'&&r.write.length>0&&r.write.length<=2048,'invalid prepared enrollment request');
 const b=Buffer.from(r.write,'base64');need(b.toString('base64')===r.write&&b.length===417&&b[32]===0,'not a first enrollment write');
 return canonical(r);
}
function privateDir(dir){
 need(typeof dir==='string'&&path.isAbsolute(dir)&&path.resolve(dir)===dir&&!dir.startsWith('/mnt/'),'private absolute Linux journal required');
 const s=fs.lstatSync(dir);need(s.isDirectory()&&!s.isSymbolicLink()&&fs.realpathSync(dir)===dir&&s.uid===process.getuid()&&(s.mode&0o077)===0,'unsafe enrollment journal');
}
function syncDir(dir){const fd=fs.openSync(dir,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY);try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
function writeOnce(dir,name,record){
 const fd=fs.openSync(path.join(dir,name),fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW|fs.constants.O_WRONLY,0o600);
 try{fs.writeFileSync(fd,JSON.stringify(record)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}syncDir(dir);
}
/** Testable transport guard. Only health/status and the exact pre-reviewed
 * SDK requests can leave this capability. No unapproved enrollment retry,
 * and no authority/relay/record-update RPC. */
export function enrollmentWriterTransport({ring,transport=globalThis.fetch}){
 need(address.test(ring)&&typeof transport==='function','invalid local ring transport');
 let allowed=null,used=new Set();
 return Object.freeze({authorizeOnce(request){need(allowed===null,'another write authorized');const key=hash(checkRequest(request,ring));need(!used.has(key),'write already attempted');allowed=key;},async fetch(input,init){
  const request=new Request(input,init),url=new URL(request.url);
  need(url.origin===ORIGIN&&!url.username&&!url.password&&!url.search&&request.method==='POST'&&!request.headers.has('authorization')&&!request.headers.has('cookie'),'nonlocal or authenticated external writer refused');
  const body=await request.clone().json(),method=url.pathname.slice(1);
  need(body?.jsonrpc==='2.0'&&body.method===method&&['health','ringStatus','submitEnrollment'].includes(method),'unexpected writer RPC');
  if(method==='health')need(body.params===undefined||body.params===null||Object.keys(body.params).length===0,'unexpected health parameters');
  if(method==='ringStatus')need(body.params?.ringProgramId===ring&&Object.keys(body.params).length===1,'wrong status ring');
  if(method==='submitEnrollment'){
   const key=hash(checkRequest(body.params,ring));need(allowed===key&&!used.has(key),'write not authorized or already attempted');
   used.add(key);allowed=null;
  }
  return transport(new Request(request,{redirect:'error',credentials:'omit',cache:'no-store'}));
 },cancel(){allowed=null;},attempts(){return used.size;}});
}
/** Actual pinned SDK RingRpc is constructed by openLocalEnrollmentWriter.
 * This core accepts it only as an in-process capability, for host tests.
 * The policy is re-read by assertAuthorized before each irreversible write. */
export function bindEnrollmentWriter({prepared,expected,ringRpc,guard,journalDirectory,assertAuthorized,decodeAddress}){
 need(prepared?.scope===SCOPE&&prepared?.production==='BLOCKED'&&prepared.status==='SIGNED_ENROLLMENTS_NOT_SUBMITTED'&&prepared.writes?.length===3,'signed fresh fixture enrollments required');
 const {ring,registry,writer}=prepared;
 need([ring,registry,writer,expected?.servicePublicKey].every(a=>typeof a==='string'&&address.test(a))&&expected?.writer===writer&&expected?.registry===registry,'writer, registry or service pin differs');
 need(typeof assertAuthorized==='function'&&typeof ringRpc?.health==='function'&&typeof ringRpc?.ringStatus==='function'&&typeof ringRpc?.submitEnrollment==='function','authorized writer capability required');
 privateDir(journalDirectory);
 const writes=prepared.writes.map(w=>({owner:w.owner,request:JSON.parse(checkRequest(w.request,ring))}));
 need(typeof decodeAddress==='function'&&writes.every(w=>address.test(w.owner)&&Buffer.from(w.request.write,'base64').subarray(0,32).equals(Buffer.from(decodeAddress(w.owner))))&&new Set(writes.map(w=>w.owner)).size===3&&new Set(writes.map(w=>hash(canonical(w.request)))).size===3,'duplicate fixture enrollment');
 let started=false;
 async function verifyWriter(){
  await assertAuthorized();
  const health=await ringRpc.health({timeoutMs:10000}),status=await ringRpc.ringStatus(ring,{timeoutMs:10000});
  need(health?.mode==='local'&&health.enrollmentWrites===true&&health.enrollmentWriterPublicKey===writer&&health.servicePublicKey===expected.servicePublicKey,'local writer service identity or role differs');
  need(status?.ringProgramId===ring&&status.state==='served'&&status.servicePublicKey===expected.servicePublicKey&&status.activation?.activated===true&&status.activation.paused===false,'ring not served and activated by pinned local service');
 }
 return Object.freeze({async submitAll(){
  need(!started,'enrollment submission already attempted');started=true;
  // Refuse to start a second sequence against the same directory, even if a
  // prior service response was lost. Keep all records on partial failure.
  writeOnce(journalDirectory,'sdk-enrollment-sequence.json',{schema:'GHOST_V48_SDK_ENROLLMENT_SEQUENCE_1',scope:FIXED_SCOPE,ring,registry,writer,servicePublicKey:expected.servicePublicKey,requests:writes.map(w=>({owner:w.owner,sha256:hash(canonical(w.request))})),production:'BLOCKED'});
  for(const w of writes){
   await verifyWriter();const digest=hash(canonical(w.request)),name='enrollment-'+digest;
   writeOnce(journalDirectory,name+'.pending.json',{owner:w.owner,requestSha256:digest,state:'ATTEMPT_RESERVED_NO_RETRY',production:'BLOCKED'});
   try{guard.authorizeOnce(w.request);await ringRpc.submitEnrollment(w.request,{timeoutMs:20000});}
   catch{throw Error('GHOST V48 enrollment writer: submission outcome unknown; preserve journal and reconcile; no retry');}
   finally{guard.cancel();}
   writeOnce(journalDirectory,name+'.ack.json',{owner:w.owner,requestSha256:digest,state:'WRITER_ACK_ONLY_NOT_FINALIZED',production:'BLOCKED'});
  }
  await verifyWriter();return Object.freeze({scope:FIXED_SCOPE,state:'WRITER_ACKNOWLEDGED_THREE_NOT_FINALIZED',count:3,production:'BLOCKED'});
 }});
}
export async function openLocalEnrollmentWriter({scope,prepared,expected,journalDirectory,assertAuthorized}){
 need(scope===FIXED_SCOPE&&process.env.ZOLANA_RING_SURFPOOL_FIXTURE==='1'&&process.env.ZOLANA_LOCALNET_URL==='http://127.0.0.1:23899','isolated local fixture required');
 const [{loadPinnedNativeSdk},{RingRpc},{PublicKey}]=await Promise.all([import('./sdk.mjs'),import('@heliuslabs/zolana-custom-rings'),import('@solana/web3.js')]);await loadPinnedNativeSdk();
 const guard=enrollmentWriterTransport({ring:prepared.ring});
 const ringRpc=new RingRpc(ORIGIN,{allowInsecureHttp:true,fetch:guard.fetch});
 return bindEnrollmentWriter({prepared,expected,ringRpc,guard,journalDirectory,assertAuthorized,decodeAddress:a=>new PublicKey(a).toBytes()});
}
