/** Local-only SDK enrollment writer. Signed writes are forwarded, not signed
 * by this adapter. A service response is never evidence of on-chain enrollment.
 * The fixture operator supplies trusted, out-of-band service and policy pins.
 * No public URL, arbitrary write, secret import or retry is supported. */
import {createHash} from 'node:crypto';
import {bindEnrollmentWriter} from './v48-enrollment-writer.mjs';
import {FIXED_SCOPE} from './v48-local-plan.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 enrollment writer: '+m);};
// The port is supplied only by the independently started test service.
export function pinnedLoopbackOrigin(value){
 need(typeof value==='string'&&/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(value),'canonical loopback writer origin required');
 const port=Number(value.split(':').at(-1));need(port>=1024&&port<=65535&&new URL(value).origin===value,'invalid local writer port');return value;
}
const address=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const signature=/^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const hash=x=>createHash('sha256').update(x).digest('hex');
const canonical=r=>JSON.stringify({ring:r.ring,write:r.write,signature:r.signature});
function checkRequest(r,ring){
 need(r&&Object.keys(r).sort().join(',')==='ring,signature,write'&&r.ring===ring&&signature.test(r.signature)&&typeof r.write==='string'&&r.write.length>0&&r.write.length<=2048,'invalid prepared enrollment request');
 const b=Buffer.from(r.write,'base64');need(b.toString('base64')===r.write&&b.length===417&&b[32]===0,'not a first enrollment write');
 return canonical(r);
}
/** Testable transport guard. Only health/status and the exact pre-reviewed
 * SDK requests can leave this capability. No unapproved enrollment retry,
 * and no authority/relay/record-update RPC. */
export function enrollmentWriterTransport({ring,origin,transport=globalThis.fetch}){
 need(address.test(ring)&&typeof transport==='function','invalid local ring transport');
 const ORIGIN=pinnedLoopbackOrigin(origin);let allowed=null,used=new Set();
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
export async function openLocalEnrollmentWriter({scope,prepared,expected,journalDirectory,assertAuthorized,origin}){
 need(scope===FIXED_SCOPE&&process.env.ZOLANA_RING_SURFPOOL_FIXTURE==='1'&&process.env.ZOLANA_LOCALNET_URL==='http://127.0.0.1:23899','isolated local fixture required');
 const [{loadPinnedNativeSdk},{RingRpc},{PublicKey}]=await Promise.all([import('./sdk.mjs'),import('@heliuslabs/zolana-custom-rings'),import('@solana/web3.js')]);await loadPinnedNativeSdk();
 const ORIGIN=pinnedLoopbackOrigin(origin);const guard=enrollmentWriterTransport({ring:prepared.ring,origin:ORIGIN});
 const ringRpc=new RingRpc(ORIGIN,{allowInsecureHttp:true,fetch:guard.fetch});
 return bindEnrollmentWriter({prepared,expected,ringRpc,guard,journalDirectory,assertAuthorized,decodeAddress:a=>new PublicKey(a).toBytes()});
}
