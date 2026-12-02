import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {createBrowserReviewGate,STEPS} from '../runtime/overlay/ops/ghost-v47/browser-review-v48.mjs';
const addr=['A','B','C','D'].map(x=>x.repeat(44));
function review(i){const {operation,step}=STEPS[i];return {scope:'LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY',production:'BLOCKED',operation,step,market:addr[0],feePayer:addr[1],signers:i===5?[addr[1],addr[2],addr[3]]:[addr[1],addr[2]],signer:addr[1],messageSha256:(i+1).toString(16).padStart(64,'0')};}
function tag(i){return ['GHLPRFO4','GHLPRFA4','GHLPRFA4','GHLPRFA4','GHLPRFS4',i<6?'GHLINIT4':'GHPUBL4!'][i%6];}
async function dir(t){const d=await fs.mkdtemp(path.join(os.tmpdir(),'v48-gate-test-'));t.after(()=>fs.rm(d,{recursive:true,force:true}));return d;}
async function readReq(d,i){const id=String(i+1).padStart(2,'0');for(let n=0;n<200;n++){try{return JSON.parse(await fs.readFile(path.join(d,`request-${id}.json`),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;await delay(5);}}throw Error('Missing test request');}
async function decide(d,p,decision='approve',digest=p.messageSha256){await fs.writeFile(path.join(d,`decision-${p.id}.json`),JSON.stringify({schema:'GHOST_V48_BROWSER_DECISION_1',id:p.id,messageSha256:digest,decision}),{mode:0o600,flag:'wx'});}
test('all twelve exact reviews, same-message cosigners, no secret or wire export',async t=>{const d=await dir(t),g=await createBrowserReviewGate(d,{timeoutMs:2000,pollMs:5});for(let i=0;i<12;i++){const r=review(i),p=g.review({...r,wire:new Uint8Array([99]),secret:'not-exported'},tag(i));const request=await readReq(d,i);assert.equal(request.messageSha256,r.messageSha256);assert(!('wire'in request)&&!('secret'in request));await decide(d,request);assert.equal(await p,true);assert.equal(await g.review({...r,signer:r.signers[1]},tag(i)),true);}assert.equal(g.assertComplete(),12);assert.equal((await fs.readdir(d)).length,24);});
test('reject production, wrong tag and out-of-order review before file creation',async t=>{const d=await dir(t),g=await createBrowserReviewGate(d);await assert.rejects(g.review({...review(0),production:'ENABLED'},tag(0)),/synthetic context/);await assert.rejects(g.review(review(1),tag(1)),/order/);await assert.rejects(g.review(review(0),'GHPUBL4!'),/instruction/);assert.deepEqual(await fs.readdir(d),[]);});
test('reject changed cosigner message after approval',async t=>{const d=await dir(t),g=await createBrowserReviewGate(d,{timeoutMs:2000,pollMs:5});const p=g.review(review(0),tag(0));await decide(d,await readReq(d,0));await p;await assert.rejects(g.review({...review(0),messageSha256:'f'.repeat(64)},tag(0)),/cosigner review changed/);});
test('reject a stale digest',async t=>{const d=await dir(t),g=await createBrowserReviewGate(d,{timeoutMs:2000,pollMs:5});const p=g.review(review(0),tag(0));const rejected=assert.rejects(p,/exact review/);await decide(d,await readReq(d,0),'approve','f'.repeat(64));await rejected;assert.throws(()=>g.assertComplete(),/incomplete/);});
test('operator rejection never authorizes signing',async t=>{const d=await dir(t),g=await createBrowserReviewGate(d,{timeoutMs:2000,pollMs:5});const p=g.review(review(0),tag(0));const rejected=assert.rejects(p,/operator rejected/);await decide(d,await readReq(d,0),'reject');await rejected;});
test('timeout refuses review',async t=>{const d=await dir(t),g=await createBrowserReviewGate(d,{timeoutMs:40,pollMs:5});await assert.rejects(g.review(review(0),tag(0)),/timed out/);});
test('stop flag prevents approval',async t=>{const d=await dir(t),g=await createBrowserReviewGate(d,{timeoutMs:2000,pollMs:5});await fs.writeFile(path.join(d,'stop'),'STOP',{mode:0o600});await assert.rejects(g.review(review(0),tag(0)),/operator stopped/);});
test('reject non-private directory',async t=>{const d=await dir(t);await fs.chmod(d,0o755);await assert.rejects(createBrowserReviewGate(d),/unsafe review directory/);});
test('concurrent review refused',async t=>{const d=await dir(t),g=await createBrowserReviewGate(d,{timeoutMs:2000,pollMs:5});const p=g.review(review(0),tag(0));await assert.rejects(g.review(review(0),tag(0)),/concurrent review/);await decide(d,await readReq(d,0));await p;});
