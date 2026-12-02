"""In-memory Chromium UI fixture: no localhost navigation, network, keys or ledger.
The real UI script renders simulated controller states. It is not a real runtime pass.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import re
KIT=Path(__file__).resolve().parents[1]
html=(KIT/'browser/index.html').read_text()
html=re.sub(r'<link[^>]*href="style\.css"[^>]*>','',html)
html=re.sub(r'<script[^>]*src="app\.js"[^>]*></script>','',html)
mock='''window.mock = {status:'READY',stage:'Fixture only',pending:null,approved:0,finalized:[],tests:{},result:null,error:null};
window.calls=[];
window.fetch=async (route,options={})=>{
 if(route==='start'){
  calls.push({route,body:JSON.parse(options.body)});
  mock={...mock,status:'RUNNING',stage:'Mock review pending',pending:{id:'01',operation:'genesis',step:'open',market:'A'.repeat(44),tag:'GHLPRFO4',signers:['B'.repeat(44),'C'.repeat(44)],messageSha256:'d'.repeat(64)}};
 }else if(route==='decision'){
  const body=JSON.parse(options.body);calls.push({route,body});
  if(body.decision==='approve')mock={...mock,pending:null,approved:1,finalized:[{operation:'genesis',step:'open'}],stage:'Mock finalized receipt'};
  else mock={...mock,status:'STOPPED',pending:null,stage:'Mock rejection'};
 }
 return {ok:true,json:async()=>structuredClone(mock)};
};'''
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 try:
  for width,action in [(390,'approve'),(1280,'reject')]:
   page=b.new_page(viewport={'width':width,'height':844});page.set_default_timeout(5000)
   page.set_content(html);page.add_style_tag(content=(KIT/'browser/style.css').read_text());page.add_script_tag(content=mock);page.add_script_tag(content=(KIT/'browser/app.js').read_text())
   page.get_by_text('READY —',exact=False).wait_for();assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
   page.locator('#start').click();page.locator('#review').wait_for(state='visible');assert page.locator('#digest').inner_text()=='d'*64
   page.locator('#'+action).click();page.locator('#review').wait_for(state='hidden')
   assert page.evaluate('calls[1].body')=={'id':'01','messageSha256':'d'*64,'decision':action}
   if action=='approve':assert page.locator('#progress').evaluate('(p)=>p.value')==1
   else:assert 'STOPPED' in page.locator('#status').inner_text()
   assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
   page.close();print(f'PASS in-memory Chromium {width}px {action} control')
 finally:b.close()
print('GHOST_V48_BROWSER_DOM_TEST_DOUBLES 2/2 PASS')
