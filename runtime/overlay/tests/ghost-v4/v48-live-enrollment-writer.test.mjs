import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pinnedLoopbackOrigin,enrollmentWriterTransport} from '../../server/src/ghost-v4-private/v48-live-enrollment-writer.mjs';
const ring='2'.repeat(32),origin='http://127.0.0.1:39123';
const request=(url,method='health',params={})=>new Request(url,{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
test('dynamic local writer origin is canonical, exact, and nonprivileged',()=>{
 for(const a of [origin,'http://127.0.0.1:65535','http://127.0.0.1:1024'])assert.equal(pinnedLoopbackOrigin(a),a);
 for(const a of ['http://localhost:39123','http://127.0.0.2:39123','http://0.0.0.0:39123','http://127.0.0.1:08080','http://127.0.0.1:80','http://127.0.0.1:65536','http://127.0.0.1:39123/','http://127.0.0.1:39123?x','http://user@127.0.0.1:39123','https://127.0.0.1:39123','http://example.org:39123'])assert.throws(()=>pinnedLoopbackOrigin(a));
});
test('writer transport is pinned to one service and only approved enrollment methods',async()=>{
 let calls=0;const g=enrollmentWriterTransport({ring,origin,transport:async r=>{assert.equal(r.redirect,'error');assert.equal(r.credentials,'omit');calls++;return new Response('{}');}});
 await g.fetch(request(origin+'/health'));
 await assert.rejects(g.fetch(request('http://127.0.0.1:39124/health')));
 await assert.rejects(g.fetch(request(origin+'/submitRelay','submitRelay')));
 await assert.rejects(g.fetch(request(origin+'/ringStatus','ringStatus',{ringProgramId:'3'.repeat(32)})));
 await g.fetch(request(origin+'/ringStatus','ringStatus',{ringProgramId:ring}));assert.equal(calls,2);
});
test('dynamic writer refuses an unapproved or duplicate signed write',async()=>{
 let calls=0;const g=enrollmentWriterTransport({ring,origin,transport:async()=>{calls++;return new Response('{}');}});
 const p={ring,write:Buffer.alloc(417).toString('base64'),signature:'2'.repeat(88)};const req=()=>request(origin+'/submitEnrollment','submitEnrollment',p);
 await assert.rejects(g.fetch(req()));g.authorizeOnce(p);await g.fetch(req());await assert.rejects(g.fetch(req()));assert.throws(()=>g.authorizeOnce(p));assert.equal(calls,1);
});
