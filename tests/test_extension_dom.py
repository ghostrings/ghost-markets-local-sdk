"""Chromium with injected wallet/controller doubles, no chain or extension."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import re
KIT=Path(__file__).resolve().parents[1]
html=(KIT/'wallet-browser/index.html').read_text()
html=re.sub(r'<link[^>]*href="style\.css"[^>]*>','',html)
html=re.sub(r'<script[^>]*src="(?:wallet|app|routes)\.js"[^>]*></script>','',html)
mock='''window.ghostV48Routes={parse:()=>({base:'/test/',page:'create'}),path:()=>'',endpoint:(ctx,action)=>action==='create'?'start':action};history.pushState=()=>{};window.payer='A'.repeat(44);const account={address:payer},wallet={name:'Local mock'};
window.ghostV48LocalWallet={list:()=>[wallet],onChange:()=>{},connect:async()=>[account],accounts:()=>[account],sign:async()=> 'AQID'};
window.mock={status:'READY',stage:'Fixture only',pending:null,approved:0,finalized:[],tests:{},result:null,error:null,payer:null,buyReady:false};window.calls=[];
const pending=(id,operation)=>({id,operation,step:'open',market:'D'.repeat(44),tag:'GHLPRFO4',feePayer:payer,signers:[payer,'B'.repeat(44)],messageSha256:'d'.repeat(64),wire:'AQID'});
window.fetch=async (route,options={})=>{if(route==='start'){calls.push({route,body:JSON.parse(options.body)});mock={...mock,status:'RUNNING',payer,stage:'Mock review',pending:pending('01','genesis')};}else if(route==='buy'){calls.push({route,body:JSON.parse(options.body)});mock={...mock,buyReady:false,pending:pending('07','buy')};}else if(route==='decision'){const body=JSON.parse(options.body);calls.push({route,body});if(body.decision==='approve')mock={...mock,pending:null,approved:6,finalized:['open','append-0','append-640','append-1280','seal','bind'].map(step=>({operation:'genesis',step})),buyReady:true,stage:'Mock genesis finalized'};else mock={...mock,pending:null,status:'STOPPED',stage:'Mock rejection'};}return {ok:true,json:async()=>structuredClone(mock)};};'''
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 try:
  for width in (390,1280):
   page=b.new_page(viewport={'width':width,'height':844});page.set_default_timeout(5000);page.set_content(html);page.add_style_tag(content=(KIT/'wallet-browser/style.css').read_text());page.add_script_tag(content=mock);page.add_script_tag(content=(KIT/'wallet-browser/app.js').read_text());page.get_by_text('READY —',exact=False).wait_for();assert page.locator('#launch-button').is_disabled() and page.locator('#trade-button').is_disabled();page.locator('#wallet').select_option('0');page.locator('#connect').click();page.locator('#account').select_option('0');assert page.locator('#launch-button').is_disabled();page.locator('#ack').check();page.locator('#launch-button').click();page.locator('#review').wait_for(state='visible');assert page.locator('#trade-button').is_disabled();page.locator('#approve').click();page.locator('#review').wait_for(state='hidden');page.locator('#route-token').click();page.locator('#trade-button').click();page.locator('#review').wait_for(state='visible');page.locator('#reject').click();page.locator('#review').wait_for(state='hidden');assert page.evaluate('calls.map(x=>x.route)')==['start','decision','buy','decision'];assert page.evaluate('calls[1].body.signedWire')=='AQID';assert page.evaluate('calls[2].body.amountLamports')=='100000000';assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');page.close();print(f'PASS {width}px wallet selection, create, signed response, buy gating, rejection (test doubles)')
 finally:b.close()
print('GHOST_V48_EXTENSION_DOM_TEST_DOUBLES 2/2 PASS')
