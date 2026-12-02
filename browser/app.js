'use strict';
const $=id=>document.getElementById(id);
let state=null,busy=false,polling=false,revision=0;
const put=(id,value)=>{$(id).textContent=value;};
function render(s){
 state=s;put('status',`${s.status} — ${s.stage}`);$('start').disabled=busy||s.status!=='READY';$('progress').value=s.finalized.length;put('counts',`${s.approved} approvals · ${s.finalized.length} / 12 finalized`);
 put('tests',Object.entries(s.tests||{}).map(([k,v])=>`${k}: ${v}`).join(' · '));
 $('review').hidden=!s.pending;
 $('approve').disabled=$('reject').disabled=busy||!s.pending;
 if(s.pending){const p=s.pending;put('review-title',`Step ${Number(p.id)} of 12 · ${p.operation} / ${p.step}`);put('market',p.market);put('tag',p.tag);put('signers',p.signers.join('\n'));put('digest',p.messageSha256);}
 $('receipts').replaceChildren(...s.finalized.map(r=>{const el=document.createElement('li');el.textContent=`${r.operation} / ${r.step} — finalized`;return el;}));
 put('error',s.error||'');put('result',s.result?(s.result.result==='TEST_DOUBLE_ONLY'?'Controller test double completed; no live ledger or proofs.':'Local TypeScript-planned runtime passed. 2 application proofs, 12 finalized receipts and 12 independent recovery process matches. Browser extension and original Ember remain unexercised. Production blocked.') :'');
}
async function get(){if(busy||polling)return;polling=true;const ticket=revision;try{const r=await fetch('state',{cache:'no-store'});if(!r.ok)throw Error('Local controller unavailable');const next=await r.json();if(ticket===revision&&!busy)render(next);}catch{put('status','Local controller unavailable — no action taken');$('start').disabled=$('approve').disabled=$('reject').disabled=true;}finally{polling=false;}}
async function post(route,body){if(busy)return;busy=true;revision++;$('start').disabled=$('approve').disabled=$('reject').disabled=true;try{const r=await fetch(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw Error('Request refused');const next=await r.json();busy=false;render(next);}catch{put('error','Request not confirmed. Wait for refreshed state; no automatic retry.');}finally{busy=false;void get();}}
$('start').addEventListener('click',()=>{if(state?.status==='READY')void post('start',{});});
function decide(decision){const p=state?.pending;if(p)void post('decision',{id:p.id,messageSha256:p.messageSha256,decision});}
$('approve').addEventListener('click',()=>decide('approve'));$('reject').addEventListener('click',()=>decide('reject'));
void get();setInterval(get,500);
