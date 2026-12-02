/** Local-only durable recovery context. The manifest contains public deployment
 * pins and relative directory names, never note openings, signing keys or vault
 * key bytes. It is not a production trust root or evidence of finality. */
import fs from 'node:fs';
import path from 'node:path';
import {bytes,hex,fixed} from '../../../shared/src/ghost-v4/abi.mjs';
const need=(v,m)=>{if(!v)throw Error('GHOST V48 restart session: '+m);};
const scope='LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY';
const fields=['domain','coordinator','pool','ring','genesisVkHash','transitionVkHash'];
const ident=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const digest=/^[a-f0-9]{64}$/;
const names=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...keys].sort().join(',');
function privateDirectory(dir){
 need(typeof dir==='string'&&path.isAbsolute(dir)&&path.resolve(dir)===dir&&!dir.startsWith('/mnt/'),'private absolute Linux path required');
 const s=fs.lstatSync(dir);
 need(s.isDirectory()&&!s.isSymbolicLink()&&fs.realpathSync(dir)===dir&&s.uid===process.getuid()&&(s.mode&0o077)===0,'unsafe private directory');return dir;
}
function rootDirectory(root){
 privateDirectory(root);need(/^ghost-v47-runtime\.[A-Za-z0-9_-]+$/.test(path.basename(root)),'fixed local runtime directory required');return root;
}
function syncDir(dir){const fd=fs.openSync(dir,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY);try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
function validate(manifest){
 need(names(manifest,['schema','scope','production','stateDirectory','keyDirectory','mint','pins','deployment'])&&manifest.schema==='GHOST_V48_RESTART_SESSION_1'&&manifest.scope===scope&&manifest.production==='BLOCKED','invalid local recovery session');
 need(typeof manifest.stateDirectory==='string'&&/^application-runtime\.[A-Za-z0-9_-]+$/.test(manifest.stateDirectory)&&typeof manifest.keyDirectory==='string'&&/^application-keys\.[A-Za-z0-9_-]+$/.test(manifest.keyDirectory),'unexpected relative directories');
 need(typeof manifest.mint==='string'&&ident.test(manifest.mint),'invalid mint');
 need(names(manifest.pins,fields)&&fields.every(f=>typeof manifest.pins[f]==='string'&&digest.test(manifest.pins[f])),'invalid market pins');
 need(manifest.pins.domain==='d6'.repeat(32)&&manifest.pins.coordinator==='4b'.repeat(32),'fixed coordinator and domain required');
 const d=manifest.deployment;
 need(names(d,['scope','genesisHash','programs'])&&d.scope===scope&&typeof d.genesisHash==='string'&&ident.test(d.genesisHash)&&Array.isArray(d.programs)&&d.programs.length===5&&new Set(d.programs.map(p=>p?.address)).size===5,'invalid local deployment');
 for(const p of d.programs)need(names(p,['address','byteLength','sha256'])&&typeof p.address==='string'&&ident.test(p.address)&&Number.isSafeInteger(p.byteLength)&&p.byteLength>=4&&p.byteLength<=4*1024*1024&&typeof p.sha256==='string'&&digest.test(p.sha256),'invalid program pin');
 return structuredClone(manifest);
}
function directories(root,m){
 const state=privateDirectory(path.join(root,m.stateDirectory));
 return {checkpointDirectory:privateDirectory(path.join(state,'checkpoints')),journalDirectory:privateDirectory(path.join(state,'journal')),keyDirectory:privateDirectory(path.join(root,m.keyDirectory))};
}
export function saveRestartSession({root,stateDirectory,keyDirectory,pins,mint,deployment}){
 rootDirectory(root);need(path.dirname(stateDirectory)===root&&path.dirname(keyDirectory)===root,'directories must belong to this runtime');
 need(names(pins,fields),'unexpected market pin fields');
 const m=validate({schema:'GHOST_V48_RESTART_SESSION_1',scope,production:'BLOCKED',stateDirectory:path.basename(stateDirectory),keyDirectory:path.basename(keyDirectory),mint,pins:Object.fromEntries(fields.map(f=>[f,hex(fixed(pins[f],32))])),deployment});directories(root,m);
 const fd=fs.openSync(path.join(root,'v48-restart-session.json'),fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW,0o600);
 try{fs.writeFileSync(fd,JSON.stringify(m)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}syncDir(root);
 return Object.freeze(m);
}
export function readRestartSession(root){
 rootDirectory(root);const fd=fs.openSync(path.join(root,'v48-restart-session.json'),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);let m;
 try{const s=fs.fstatSync(fd);need(s.isFile()&&s.nlink===1&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.size>0&&s.size<=16384,'unsafe recovery manifest');m=validate(JSON.parse(fs.readFileSync(fd,'utf8')));}finally{fs.closeSync(fd);}
 return {manifest:m,pins:Object.fromEntries(fields.map(f=>[f,bytes(m.pins[f],32)])),...directories(root,m)};
}
/** The CLI cannot submit or construct a transaction. The original recovery
 * code checks the local genesis, program pins, encrypted checkpoint, exact wire
 * receipt and expected account hashes. No stale lock is deleted here. */
export async function recoverPersistedV48Intent({root,candidateId,recordFinalized=false}){
 need(typeof candidateId==='string'&&digest.test(candidateId)&&typeof recordFinalized==='boolean','explicit candidate and reconciliation mode required');
 const s=readRestartSession(root);
 const [{openCheckpointVault},{nativeMarket},{recoverLocalV48Intent}]=await Promise.all([import('./checkpoints.mjs'),import('../../../web/src/native-v4/client.mjs'),import('./v48-recovery.mjs')]);
 const vault=openCheckpointVault(s.checkpointDirectory,s.keyDirectory);
 const market=nativeMarket(s.pins,s.manifest.mint);
 return recoverLocalV48Intent({vault,pins:s.pins,market,candidateId,deployment:s.manifest.deployment,journalDirectory:s.journalDirectory,recordFinalized});
}
