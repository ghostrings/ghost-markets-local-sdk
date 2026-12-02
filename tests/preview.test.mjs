import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {previewHtml,buildPreview} from '../scripts/build-preview.mjs';
import {makeServer} from '../scripts/preview-server.mjs';

test('preview preserves fixed form references and disables transaction controls',()=>{
 const html=previewHtml();
 for(const text of ['OFFLINE PREVIEW','id="launch-form"','id="trade-form"','3,223,654.693883','0.097 SOL','0.003 SOL','id="launch-button" type="button" disabled','id="trade-button" type="button" disabled','id="wallet" disabled'])assert.ok(html.includes(text),text);
 assert.ok(!html.includes('@@'));assert.ok(!html.includes('src="wallet.js"'));assert.ok(!html.includes('src="entry.js"'));
});
test('preview build emits only four static assets',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ghost-preview-'));
 try{buildPreview(dir);assert.equal(readFileSync(join(dir,'index.html'),'utf8'),previewHtml());const js=readFileSync(join(dir,'preview.js'),'utf8');assert.doesNotMatch(js,/fetch\(|WebSocket|signTransaction|wallet\.connect/);}finally{rmSync(dir,{recursive:true,force:true});}
});
async function serving(fn){const s=makeServer();s.listen(0,'127.0.0.1');await once(s,'listening');try{await fn(`http://127.0.0.1:${s.address().port}`);}finally{s.closeAllConnections();await new Promise(r=>s.close(r));}}
test('loopback preview serves only static assets and disables network connections',()=>serving(async base=>{
 for(const path of ['/','/preview.js','/preview.css','/local.css']){const r=await fetch(base+path);assert.equal(r.status,200);assert.match(r.headers.get('content-security-policy'),/connect-src 'none'/);}
 assert.equal((await fetch(base+'/package.json')).status,404);assert.equal((await fetch(base+'/wallet.js')).status,404);
}));
test('preview rejects mutation requests',()=>serving(async base=>{
 for(const path of ['/','/create/start','/token/buy'])assert.equal((await fetch(base+path,{method:'POST',body:'{}'})).status,405);
}));
