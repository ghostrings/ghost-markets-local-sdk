#!/usr/bin/env python3
"""Serve the pinned, isolated Ember forms through the unchanged local runtime.
The only transaction actions are the existing fixed create, buy and review.
"""
import argparse,hashlib,importlib.util,json,os,secrets,subprocess,tempfile,threading
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
HERE=Path(__file__).resolve().parent;KIT=HERE.parent

def load(name,p):
 spec=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
base=load('sdk_lifecycle_controller',KIT/'sdk-browser/controller.py')
builder=load('ember_local_build',HERE/'build.py')
need=base.need;read_json=base.read_json;write_once=base.write_once

class EmberRun(base.WalletRun):
 def __init__(self,directory,paths,*,build_report,commands=None):
  super().__init__(directory,paths,commands=commands);self.route_events=[];self.ember_result=None;self.build_report=build_report
 def state(self):
  with self.lock:
   s=super().state();s['surface']='EMBER_PINNED_LOCAL_FORMS'
   if self.status=='PASSED' and self.ember_result is None:s.update(status='RUNNING',stage='Checking Ember route evidence',result=None,buyReady=False)
   elif self.ember_result is not None:s['result']=self.ember_result
   return s
 def event(self,page,action,**details):
  record={'page':page,'action':action,**details};write_once(self.directory/f'ember-route-{len(self.route_events)+1:02}.json',record);self.route_events.append(record)
 def start_on(self,page,body):
  with self.lock:
   need(page=='create','Launch route required');super().start(body);self.event(page,'create')
 def buy_on(self,page,body):
  with self.lock:
   need(page=='token','Trade route required');super().authorize_buy(body);self.event(page,'buy')
 def decide_on(self,page,body):
  with self.lock:
   r=self.pending();need(r is not None,'No current review');need(page==('create' if r['operation']=='genesis' else 'token'),'Review belongs to another route')
   super().decide(body);self.event(page,'decision',id=r['id'],messageSha256=r['messageSha256'],decision=body['decision'])
 def work(self):
  super().work()
  with self.lock:
   if self.status!='PASSED':return
   try:
    validate_routes(self.route_events,self.gate,self.payer)
    records=[self.directory/f'ember-route-{i:02}.json' for i in range(1,15)]
    need([read_json(p) for p in records]==self.route_events,'Durable route evidence differs')
    need(self.build_report['originalInputs']==builder.PINS and self.build_report['production']=='BLOCKED' and self.build_report['publicHandlersLoaded'] is False,'Invalid Ember build evidence')
    report={**self.result,'result':'PASSED_LOCAL_EMBER_PINNED_FORMS' if self.commands is None else 'TEST_DOUBLE_ONLY','emberSurface':'PINNED_ORIGINAL_FORM_CONTROLS_LOCAL_VARIANT','routeEvents':14,'routeBoundDecisions':12,'routeRecordSha256':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in records},'pageBuild':self.build_report,'publicRoutes':'UNCHANGED','production':'BLOCKED','release':'BLOCKED'}
    write_once(self.directory/'ember-result.json',report);self.ember_result=report;self.stage='Pinned Ember local forms, wallet signatures and same-custody settlement matched'
    print('GHOST_V48_EMBER_LOCAL_FORMS_RUNTIME_PASSED_LOCAL_ONLY' if self.commands is None else 'GHOST_V48_EMBER_LOCAL_FORMS_TEST_DOUBLE_COMPLETE',flush=True)
   except (ValueError,OSError,KeyError,TypeError) as e:
    self.status='STOPPED';self.stage='Ember route evidence did not match; preserve results';self.error=str(e)[:180];self.result=None
    print('GHOST_V48_EMBER_ROUTE_EVIDENCE_STOPPED',flush=True)

def validate_routes(events,gate,payer):
 need(type(events) is list and len(events)==14,'Incomplete route sequence')
 need(events[0]=={'page':'create','action':'create'} and events[7]=={'page':'token','action':'buy'},'Create/buy route sequence differs')
 for i,event in enumerate(events[1:7]+events[8:],1):
  r=base.valid_wallet_request(read_json(gate/f'request-{i:02}.json'),i,payer)
  need(event=={'page':'create' if i<=6 else 'token','action':'decision','id':r['id'],'messageSha256':r['messageSha256'],'decision':'approve'},'Route-bound review differs')
 return True

def serve(run,bundle,assets,port=0):
 token=secrets.token_urlsafe(24)
 # Read only exact generated assets at startup. No generic filesystem handler.
 names={'index.html':'text/html','style.css':'text/css','app.css':'text/css','market.css':'text/css','ember.css':'text/css','local.css':'text/css','routes.js':'text/javascript','entry.js':'text/javascript','ghost.svg':'image/svg+xml'}
 asset_map={n:((assets/n).read_bytes(),typ) for n,typ in names.items()}
 for n,(b,_) in asset_map.items():need(hashlib.sha256(b).hexdigest()==run.build_report['generatedFiles'][n],'Generated Ember asset differs')
 asset_map['wallet.js']=(bundle.read_bytes(),'text/javascript')
 class Handler(BaseHTTPRequestHandler):
  def log_message(self,*args):pass
  def reply(self,status,data,ctype='application/json; charset=utf-8'):
   self.send_response(status);self.send_header('Content-Type',ctype);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.send_header('Referrer-Policy','no-referrer');self.send_header('X-Content-Type-Options','nosniff');self.send_header('X-Frame-Options','DENY');self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");self.end_headers();self.wfile.write(data)
  def json(self,status,obj):self.reply(status,json.dumps(obj).encode())
  def route(self):
   host=f'127.0.0.1:{self.server.server_port}';need(self.client_address[0]=='127.0.0.1' and self.headers.get('Host')==host,'Loopback host required');prefix='/'+token+'/';need(self.path.startswith(prefix),'Unknown local session');return self.path[len(prefix):],'http://'+host
  def do_GET(self):
   try:
    route,_=self.route()
    if route in ('create/state','token/state'):self.json(200,run.state());return
    key='index.html' if route in ('','create','token') else route
    if key not in asset_map or route=='index.html':self.json(404,{'error':'Not found'});return
    b,typ=asset_map[key];self.reply(200,b,typ+'; charset=utf-8')
   except (ValueError,OSError):self.json(403,{'error':'Local session unavailable'})
  def do_POST(self):
   try:
    route,origin=self.route();need(self.headers.get('Origin')==origin and self.headers.get('Content-Type')=='application/json','Same-origin JSON required')
    n=int(self.headers.get('Content-Length','0'));need(0<n<=8192,'Invalid body length');body=json.loads(self.rfile.read(n))
    if route=='create/start':run.start_on('create',body)
    elif route=='token/buy':run.buy_on('token',body)
    elif route in ('create/decision','token/decision'):run.decide_on(route.split('/')[0],body)
    else:raise ValueError('Unknown action')
    self.json(200,run.state())
   except (ValueError,TypeError,KeyError,OSError):self.json(409,{'error':'Request refused; no automatic retry'})
 server=ThreadingHTTPServer(('127.0.0.1',port),Handler);server.daemon_threads=True;return server,f'http://127.0.0.1:{server.server_port}/{token}/'

def new_evidence_directory():
 # Keep the existing lifecycle runner's strict browser-gate path contract.
 return Path(tempfile.mkdtemp(prefix='ghost-v48-browser.ember-',dir=Path.home()/'ghost-dev-gates'))

def main():
 os.umask(0o077);p=argparse.ArgumentParser(description=__doc__);p.add_argument('paths',nargs=6);args=p.parse_args();paths=[Path(a).resolve(strict=True) for a in args.paths]
 directory=new_evidence_directory();bundle=directory/'wallet.js';app=paths[3];assets=directory/'ember-pages'
 import runpy
 runpy.run_path(str(KIT/'runtime/prepare-sdk-owned-lifecycle.py'))['verify_app'](app)
 report=builder.build(app/'web',assets);print('GHOST_V48_EMBER_LOCAL_PAGE_BUILD PASS',flush=True)
 subprocess.run(['node',str(app/'ops/ghost-v48/build-extension-browser.mjs'),str(bundle)],cwd=app,check=True,env={**os.environ,'NODE_ENV':'production'})
 run=EmberRun(directory,paths,build_report=report);server,url=serve(run,bundle,assets)
 print('Open the isolated Ember Launch route:\n'+url+'create',flush=True)
 print('Disposable localnet v1 wallet only. Production BLOCKED. Evidence directory: '+str(directory),flush=True)
 try:server.serve_forever(poll_interval=.25)
 except KeyboardInterrupt:run.stop();print('\nStopping at the next safe approval boundary. Preserve evidence; never resubmit an unknown transaction.',flush=True)
 finally:server.server_close()
if __name__=='__main__':main()
