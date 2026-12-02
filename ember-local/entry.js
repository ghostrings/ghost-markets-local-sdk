'use strict';
// Actual original launch-form/trade-form submit controls, connected only to
// the existing fixed local fixture. No legacy script, arbitrary RPC or send API.
const $=id=>document.getElementById(id);
const routes=window.ghostV48Routes,session=routes.parse(location.href);
let page=session.page,routeValid=true,state=null,busy=false,polling=false,revision=0,api=null,wallets=[],selectedWallet=null,accounts=[],selectedAccount=null;
const put=(id,v)=>{$(id).textContent=v;};
function option(value,text){const o=document.createElement('option');o.value=value;o.textContent=text;return o;}
function connected(){return !!(api&&selectedWallet&&selectedAccount&&api.accounts(selectedWallet).includes(selectedAccount));}
function matching(){return connected()&&(!state?.payer||selectedAccount.address===state.payer);}
function active(){return state?.status==='READY'||state?.status==='RUNNING';}
function pendingPage(){return state?.pending?(state.pending.operation==='genesis'?'create':'token'):null;}
function buttons(){
 const ready=state?.status==='READY',samePayer=matching(),reconnect=active()&&(!state?.payer||!samePayer),wrongPage=pendingPage()&&pendingPage()!==page;
 for(const id of ['wallet','connect','account','ack','launch-button','trade-button','route-create','route-token','approve','reject'])$(id).disabled=true;
 if(!routeValid||busy||!state)return;
 $('wallet').disabled=!reconnect;$('connect').disabled=!reconnect||!wallets.length||$('wallet').value==='';$('account').disabled=!reconnect||!accounts.length;
 $('ack').disabled=!active()||!samePayer;
 $('launch-button').disabled=page!=='create'||!ready||!samePayer||!$('ack').checked;
 $('trade-button').disabled=page!=='token'||!samePayer||!$('ack').checked||!state.buyReady;
 $('route-create').disabled=!!state.pending&&pendingPage()!=='create';
 $('route-token').disabled=state.pending?pendingPage()!=='token':(!state.buyReady&&!state.buyAuthorized&&state.status!=='PASSED');
 $('approve').disabled=!samePayer||!$('ack').checked||!state.pending||!!wrongPage;
 $('reject').disabled=!state.pending||!!wrongPage;
}
function showRoute(){document.body.dataset.page=page==='create'?'create':'market';$('launch-form').hidden=page!=='create';$('trade-form').hidden=page!=='token';put('route-heading',page==='create'?'Create a local market':'Trade the local market');for(const name of ['create','token'])$('route-'+name).setAttribute('aria-current',name===page?'page':'false');if(state?.pending)put('review-route-note',pendingPage()===page?'Review is bound to this local route.':'Open the '+(pendingPage()==='create'?'Launch':'Trade')+' route to review this step.');buttons();}
function go(next){if(!routeValid||busy||!['create','token'].includes(next)||$("route-"+next).disabled)return;revision++;page=next;history.pushState(null,'',routes.path(session,next));showRoute();void get();}
$('route-create').onclick=()=>go('create');$('route-token').onclick=()=>go('token');
document.querySelector('.brand').onclick=e=>{e.preventDefault();go('create');};
window.addEventListener('popstate',()=>{revision++;try{const current=routes.parse(location.href);if(current.base!==session.base)throw Error();page=current.page;routeValid=true;showRoute();void get();}catch{routeValid=false;put('error','Invalid local route');buttons();}});
function refreshWallets(){
 if(!api||!active())return;
 const keep=selectedWallet;wallets=api.list();$('wallet').replaceChildren(option('',wallets.length?'Choose a compatible wallet':'No localnet v1 wallet found'),...wallets.map((w,i)=>option(String(i),w.name)));
 if(keep&&wallets.includes(keep)&&connected())$('wallet').value=String(wallets.indexOf(keep));
 else{selectedWallet=null;selectedAccount=null;accounts=[];$('account').replaceChildren();$('ack').checked=false;}
 buttons();
}
function initWallet(){if(api||!window.ghostV48LocalWallet)return;api=window.ghostV48LocalWallet;api.onChange(refreshWallets);if(active())refreshWallets();}
function render(s){const initial=state===null;state=s;put('status',`${s.status} — ${s.stage}`);$('progress').value=s.finalized.length;put('counts',`${s.approved} wallet responses · ${s.finalized.length} / 12 finalized`);put('tests',Object.entries(s.tests||{}).map(([k,v])=>`${k}: ${v}`).join(' · '));$('review').hidden=!s.pending;
 if(s.payer)put('payer-note','This run is bound to '+s.payer+'. If reloading, reconnect only to this same disposable account.');
 if(s.pending){const p=s.pending;put('review-title',`Step ${Number(p.id)} of 12 · ${p.operation} / ${p.step}`);put('market',p.market);put('tag',p.tag);put('payer',p.feePayer);put('signers',p.signers.join('\n'));put('digest',p.messageSha256);}
 $('receipts').replaceChildren(...s.finalized.map(r=>{const el=document.createElement('li');el.textContent=`${r.operation} / ${r.step} — finalized`;return el;}));put('error',s.error||'');put('result',s.result?(s.result.result==='TEST_DOUBLE_ONLY'?'Controller test double completed; no real wallet or ledger.':'Local Ember forms passed: 3 SDK enrollments, 2 SDK funding transactions, 12 wallet signatures, 12 finalized receipts and same-custody settlement. Production remains blocked.'):'');
 put('launch-output',s.finalized.length>=6?'Genesis finalized. Open Trade to prepare the fixed buy.':'');put('trade-output',s.finalized.length===12&&s.result?'Local settlement reconciled.':'');if(initial){initWallet();refreshWallets();}showRoute();}
async function get(){if(busy||polling||!routeValid)return;polling=true;const ticket=revision,from=page;try{const r=await fetch(routes.endpoint(session,from,'state'),{cache:'no-store'});if(!r.ok)throw Error();const next=await r.json();if(ticket===revision&&!busy&&from===page)render(next);}catch{if(ticket===revision){state=null;put('status','Local controller unavailable — no action taken');buttons();}}finally{polling=false;}}
async function request(from,action,body){if(!routeValid||from!==page)throw Error('Local route changed');const r=await fetch(routes.endpoint(session,from,action),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw Error('Request refused');const next=await r.json();if(from===page&&routeValid)render(next);}
async function task(fn){if(!routeValid||busy)return;busy=true;revision++;buttons();try{await fn();}catch{put('error','Action not confirmed. No automatic retry. Review current state.');}finally{busy=false;buttons();void get();}}
$('wallet').onchange=()=>{selectedWallet=null;selectedAccount=null;accounts=[];$('account').replaceChildren();$('ack').checked=false;put('wallet-status','Connect a disposable localnet account.');buttons();};
$('connect').onclick=()=>void task(async()=>{if(!active())throw Error();const w=wallets[Number($('wallet').value)];if(!w||!api||$('wallet').value==='')throw Error();const a=await api.connect(w);selectedWallet=w;accounts=a.filter(x=>!state?.payer||x.address===state.payer);selectedAccount=null;$('account').replaceChildren(option('','Choose disposable account'),...accounts.map((x,i)=>option(String(i),x.address)));$('ack').checked=false;put('wallet-status',accounts.length?'Choose the matching disposable account.':'This wallet does not expose the original local fee payer.');});
$('account').onchange=()=>{selectedAccount=$('account').value===''?null:accounts[Number($('account').value)];$('ack').checked=false;put('wallet-status',selectedAccount?'Selected local account: '+selectedAccount.address:'No matching account selected.');buttons();};$('ack').onchange=buttons;
$('launch-form').onsubmit=e=>{e.preventDefault();void task(async()=>{if(page!=='create'||state?.status!=='READY'||!matching()||!$('ack').checked)throw Error();await request('create','create',{payer:selectedAccount.address,disposableLocalOnly:true});});};
$('trade-form').onsubmit=e=>{e.preventDefault();void task(async()=>{if(page!=='token'||!state?.buyReady||!matching()||!$('ack').checked)throw Error();await request('token','buy',{amountLamports:'100000000'});});};
$('approve').onclick=()=>void task(async()=>{const p=state?.pending,from=page,account=selectedAccount,wallet=selectedWallet;if(!p||pendingPage()!==from||!matching()||!$('ack').checked)throw Error();const signedWire=await api.sign({wallet,account,pending:p,index:state.finalized.length});if(from!==page||wallet!==selectedWallet||account!==selectedAccount||!matching())throw Error();await request(from,'decision',{id:p.id,messageSha256:p.messageSha256,decision:'approve',signedWire});});
$('reject').onclick=()=>void task(async()=>{const p=state?.pending,from=page;if(!p||pendingPage()!==from)throw Error();await request(from,'decision',{id:p.id,messageSha256:p.messageSha256,decision:'reject'});});
showRoute();window.addEventListener('ghost-v48-wallet-ready',initWallet);initWallet();void get();setInterval(get,500);
