"""Chromium with injected wallet and HTTP response doubles.
Runs the generated original-form variant and the real browser entry script.
No claim of a live extension, proof, or ledger from these DOM tests.
"""
import importlib.util,re,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
KIT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('ember_builder',KIT/'ember-local/build.py');b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)
WEB=Path(sys.argv[1]).resolve(strict=True)
src=b.read_sources(WEB);html=b.render(src).decode();html=re.sub(r'<link[^>]*>','',html);html=re.sub(r'<script[^>]*></script>','',html)
mock='''
const payer='A'.repeat(44),other='B'.repeat(44),account={address:payer},wrongAccount={address:other},wallet={name:'Matching wallet'},wrongWallet={name:'Other wallet'};
window.mockPage=INITIAL_PAGE;
window.ghostV48Routes={parse:()=>({base:'/test/',page:window.mockPage}),path:(ctx,page)=>page,endpoint:(ctx,page,action)=>page+'/'+action};
history.pushState=(x,y,path)=>{window.mockPage=path;};
window.ghostV48LocalWallet={list:()=>[wallet,wrongWallet],onChange:()=>{},connect:async w=>w===wallet?[account]:[wrongAccount],accounts:w=>w===wallet?[account]:[wrongAccount],sign:async()=> 'AQID'};
const finalized=['open','append-0','append-640','append-1280','seal','bind'].map(step=>({operation:'genesis',step}));
const pending=(id,operation)=>({id,operation,step:'open',market:'D'.repeat(44),tag:'GHLPRFO4',feePayer:payer,signers:[payer,'C'.repeat(44)],messageSha256:'d'.repeat(64),wire:'AQID'});
window.mock={status:'READY',stage:'Fixture only',pending:null,approved:0,finalized:[],tests:{},result:null,error:null,payer:null,buyReady:false};
if(RELOAD_CASE)mock={...mock,status:'RUNNING',payer,stage:'Existing buy pending',pending:pending('07','buy'),approved:6,finalized,buyAuthorized:true};
window.calls=[];
window.fetch=async (route,options={})=>{if(route==='create/create'){calls.push({route,body:JSON.parse(options.body)});mock={...mock,status:'RUNNING',payer,stage:'Mock review',pending:pending('01','genesis')};}else if(route==='token/buy'){calls.push({route,body:JSON.parse(options.body)});mock={...mock,buyReady:false,buyAuthorized:true,pending:pending('07','buy')};}else if(route.endsWith('/decision')){const body=JSON.parse(options.body);calls.push({route,body});if(body.decision==='approve')mock=route==='create/decision'?{...mock,pending:null,approved:6,finalized,buyReady:true,stage:'Mock genesis finalized'}:{...mock,pending:null,approved:7,stage:'Mock buy open submitted'};else mock={...mock,pending:null,status:'STOPPED',stage:'Mock rejection'};}else if(!route.endsWith('/state'))throw Error('Unexpected request');return {ok:true,json:async()=>structuredClone(mock)};};
'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 def setup(width,reload=False):
  page=browser.new_page(viewport={'width':width,'height':844});page.set_default_timeout(5000);page.set_content(html)
  for n in ('style','app','market','ember'):page.add_style_tag(content=src['src/'+n+'.css'].decode())
  page.add_style_tag(content=(KIT/'ember-local/local.css').read_text());page.add_script_tag(content=mock.replace('INITIAL_PAGE',"'create'").replace('RELOAD_CASE','true' if reload else 'false'));page.add_script_tag(content=(KIT/'ember-local/entry.js').read_text());page.get_by_text('RUNNING —' if reload else 'READY —',exact=False).wait_for();return page
 try:
  for width in (390,1280):
   page=setup(width);assert page.locator('#launch-button').is_disabled() and page.locator('#trade-button').is_disabled();assert page.locator('#route-token').is_disabled()
   assert page.locator('#launch-form').evaluate('(e)=>e.tagName')=='FORM' and page.locator('#trade-form').evaluate('(e)=>e.tagName')=='FORM'
   assert page.locator('#amount').evaluate('(e)=>e.readOnly')
   page.locator('#wallet').select_option('0');page.locator('#connect').click();page.locator('#account').select_option('0');assert page.locator('#launch-button').is_disabled();page.locator('#ack').check();page.locator('#launch-button').click();page.locator('#review').wait_for(state='visible');assert page.locator('#trade-button').is_disabled() and page.locator('#route-token').is_disabled();page.locator('#approve').click();page.locator('#review').wait_for(state='hidden');page.locator('#route-token').click();page.locator('#trade-form').wait_for(state='visible');assert page.locator('#launch-form').is_hidden();page.locator('#trade-button').click();page.locator('#review').wait_for(state='visible');page.locator('#reject').click();page.locator('#review').wait_for(state='hidden');assert page.evaluate('calls.map(x=>x.route)')==['create/create','create/decision','token/buy','token/decision'];assert page.evaluate('calls[1].body.signedWire')=='AQID';assert page.evaluate('calls[2].body.amountLamports')=='100000000';assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');page.close();print(f'PASS {width}px original form submission, local route gating, review and rejection (doubles)')
  page=setup(390,True);assert page.locator('#review').is_visible() and page.locator('#approve').is_disabled();assert page.locator('#route-token').is_enabled()
  page.locator('#wallet').select_option('1');page.locator('#connect').click();page.get_by_text('This wallet does not expose the original local fee payer.').wait_for();assert page.locator('#account').locator('option').count()==1 and page.locator('#approve').is_disabled()
  page.locator('#wallet').select_option('0');page.locator('#connect').click();page.locator('#account').select_option('0');page.locator('#ack').check();assert page.locator('#approve').is_disabled();page.locator('#route-token').click();assert page.locator('#approve').is_enabled();page.locator('#approve').click();page.locator('#review').wait_for(state='hidden');assert page.evaluate('calls.map(x=>x.route)')==['token/decision'];assert page.evaluate('calls[0].body.id')=='07';page.close();print('PASS refreshed active session rejects different wallet and wrong route, reconnects only to same payer (doubles)')
 finally:browser.close()
print('GHOST_V48_EMBER_DOM_TEST_DOUBLES 3/3 PASS')
