import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const ctx=vm.createContext({URL});vm.runInContext(fs.readFileSync(new URL('../wallet-browser/routes.js',import.meta.url),'utf8'),ctx);const routes=ctx.ghostV48Routes;
const token='a'.repeat(32),base='http://127.0.0.1:38389/'+token+'/';
test('isolated Ember create and trade aliases map only to fixed local endpoints',()=>{for(const page of ['','create','token']){const c=routes.parse(base+page);assert.equal(c.page,page||'create');assert.equal(routes.path(c,'token'),'/'+token+'/token');assert.equal(routes.endpoint(c,'create'),'/'+token+'/create/start');assert.equal(routes.endpoint(c,'buy'),'/'+token+'/token/buy');assert.throws(()=>routes.endpoint(c,'sendTransaction'));}});
test('public host, alternate loopback, malformed session, query override and foreign route denied',()=>{for(const href of ['https://example.com/'+token+'/create','http://localhost:38389/'+token+'/create','http://127.0.0.1:38389/invalid/create',base+'create?rpc=mainnet',base+'token#other',base+'wallet',base+'../create','http://127.0.0.1/'+token+'/create'])assert.throws(()=>routes.parse(href));});
