#!/usr/bin/env python3
"""One fixed local fixture with a disposable Wallet Standard v1 fee payer.
No external RPC, key import, generic transaction API, or mainnet authorization."""
import argparse, base64, hashlib, importlib.util, json, os, re, secrets, stat, subprocess, sys, tempfile, threading
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
HERE=Path(__file__).resolve().parent; KIT=HERE.parent
spec=importlib.util.spec_from_file_location('v48_review_baseline',KIT/'browser/controller.py')
prior=importlib.util.module_from_spec(spec);spec.loader.exec_module(prior)
STEPS=prior.STEPS;B58=prior.B58;HEX=prior.HEX;need=prior.need;read_json=prior.read_json;write_once=prior.write_once

def canonical_wire(value):
    need(type(value) is str and 0<len(value)<=5464,'Invalid packet size')
    try: wire=base64.b64decode(value,validate=True)
    except (ValueError,TypeError):raise ValueError('Invalid packet encoding')
    need(0<len(wire)<=4096 and base64.b64encode(wire).decode()==value,'Invalid packet encoding')
    return value

def valid_wallet_request(r,i,payer):
    need(type(r) is dict and set(r)=={'schema','id','operation','step','market','feePayer','signers','messageSha256','tag','wire','checkpointId'},'Invalid review fields')
    need(r['schema']=='GHOST_V48_EXTENSION_REVIEW_1' and r['feePayer']==payer and isinstance(r['checkpointId'],str) and HEX.fullmatch(r['checkpointId']),'Wrong local wallet context')
    safe={k:v for k,v in r.items() if k not in ('wire','checkpointId')};safe['schema']='GHOST_V48_BROWSER_REVIEW_1';prior.valid_request(safe,i)
    need(r['signers'][0]==payer,'Unexpected fee payer order');canonical_wire(r['wire']);return r

def expected_result(r,payer):
    required={'result':'PASSED_LOCAL_V48_EXTENSION_RUNTIME','scope':'FIXED_SYNTHETIC_LOCAL_GENESIS_AND_FIRST_BUY','proofsGeneratedAndVerified':2,'finalizedCoordinatorTransactions':12,'version':'1','tokensRaw':'3223654693883','principalLamports':'97000000','feeLamports':'3000000','creatorDue':'900000','platformDue':'2100000','browserReview':'EXPLICIT_LOCAL_V1_WALLET_SIGNATURES','browserReviews':12,'browserWallet':'EXERCISED_LOCAL_V1_FEE_PAYER','browserWalletSignatures':12,'executionPayer':payer,'explicitCreateAndBuy':True,'typescriptNativePlanGeneration':'EXERCISED_PINNED_TYPESCRIPT_SDK','nativePlannerProof':'EXERCISED_PINNED_TYPESCRIPT_SDK','fundingEnrollment':'RUST_BOOTSTRAP_FRESH_SYNTHETIC_ROLES','liveRecoveryReads':12,'independentRecoveryReads':12,'interruptedSenderMatches':1,'interruptedBrowserRecovery':'GENESIS_SENDER_ACK_DISCARDED_SIGKILL_RECOVERED','uncertainSendRecovery':'DISCARDED_LOCAL_ACK_FINALIZED_EXACT_WIRE_NO_RESUBMIT','permanentLiquidityLock':'NOT_ESTABLISHED','legacyEmberButtons':'UNCHANGED','production':'BLOCKED','release':'BLOCKED'}
    need(all(r.get(k)==v and type(r.get(k)) is type(v) for k,v in required.items()),'Extension runtime acceptance fields differ')
    receipts=r.get('receipts');need(type(receipts) is list and len(receipts)==12 and [(x.get('operation'),x.get('step')) for x in receipts]==STEPS,'Incomplete finalized sequence')
    need(all(isinstance(x.get('signature'),str) and re.fullmatch(r'[1-9A-HJ-NP-Za-km-z]{64,88}',x['signature']) and type(x.get('slot')) is int and x['slot']>=0 for x in receipts),'Invalid receipt')
    need(len({x['signature'] for x in receipts})==12 and all(a['slot']<=b['slot'] for a,b in zip(receipts,receipts[1:])),'Duplicate or out-of-order receipts')
    return required

class WalletRun(prior.Run):
    def __init__(self,directory,paths,*,commands=None):
        super().__init__(directory,paths,commands=commands);self.payer=None;self.buy_pending=False;self.buy_authorized=False
    def start(self,body):
        with self.lock:
            need(self.status=='READY' and type(body) is dict and set(body)=={'payer','disposableLocalOnly'} and body['disposableLocalOnly'] is True and isinstance(body['payer'],str) and B58.fullmatch(body['payer']),'Select one disposable local wallet')
            self.payer=body['payer'];super().start()
    def pending(self):
        i=len(self.finalized)+1
        if i>12 or self.approved!=len(self.finalized):return None
        p=self.gate/f'request-{i:02}.json';d=self.gate/f'decision-{i:02}.json'
        if p.exists() and not d.exists():
            need(i<=6 or self.buy_authorized,'Buy was not authorized');return valid_wallet_request(read_json(p),i,self.payer)
        return None
    def state(self):
        s=super().state();s.update({'payer':self.payer,'buyReady':self.status=='RUNNING' and self.buy_pending and not self.buy_authorized and len(self.finalized)==6,'buyAuthorized':self.buy_authorized});return s
    def authorize_buy(self,body):
        with self.lock:
            need(self.state()['buyReady'] and body=={'amountLamports':'100000000'},'Genesis must finalize before explicit fixed buy')
            genesis=valid_wallet_request(read_json(self.gate/'request-06.json'),6,self.payer)
            write_once(self.gate/'buy-intent.json',{'schema':'GHOST_V48_FIXED_BUY_INTENT_1','payer':self.payer,'market':genesis['market'],'amountLamports':'100000000'});self.buy_authorized=True;self.stage='Explicit fixed buy accepted; preparing proof'
    def decide(self,body):
        with self.lock:
            need(self.status=='RUNNING','Run is not accepting signatures');r=self.pending();need(r is not None,'No current review')
            need(type(body) is dict and body.get('id')==r['id'] and body.get('messageSha256')==r['messageSha256'] and body.get('decision') in ('approve','reject'),'Stale or mismatched review')
            approve=body['decision']=='approve'
            need(set(body)=={'id','messageSha256','decision'}|({'signedWire'} if approve else set()),'Unexpected response fields')
            if approve:canonical_wire(body['signedWire'])
            write_once(self.gate/f"decision-{r['id']}.json",{'schema':'GHOST_V48_EXTENSION_DECISION_1',**body})
            if approve:self.approved+=1;self.stage='Wallet returned exact packet; verifying signature before local send'
            else:self.stage='Wallet review rejected; stopping before send'
    def log_line(self,line):
        super().log_line(line)
        with self.lock:
            if line=='GHOST_V48_FIXED_BUY_INTENT_PENDING':self.buy_pending=True;self.stage='Genesis finalized — choose fixed local buy'
            elif line=='GHOST_V48_GENESIS_SENDER_TERMINATED_AFTER_SEND':self.stage='Sender terminated; recovering durable intent'
            elif line=='GHOST_V48_LOST_ACK_OUTCOME_UNKNOWN PASS':self.stage='Submission response deliberately lost; no retry'
            elif line=='GHOST_V48_LOST_ACK_FINALIZED_MATCH PASS':self.stage='Unknown send reconciled against the exact finalized wire'
            elif line=='GHOST_V48_INTERRUPTED_SENDER_RECOVERED PASS':self.stage='Interrupted sender intent reconciled against local ledger'
    def work(self):
        try:
            if self.commands is None:
                w,first,v4,app,runtime,evidence=self.paths
                for name,h in prior.BASELINE.items():need(hashlib.sha256((evidence.parent/name).read_bytes()).hexdigest()==h,'Retained V4.7 baseline differs')
                self.command('Wallet regression',['bash',str(KIT/'tests/wallet-preflight.sh'),str(app),str(evidence)],required_markers=('GHOST_V48A_WALLET_ADAPTER_TESTS 8/8','GHOST_V48A_OFFLINE_WALLET_PREFLIGHT_PASSED_LOCAL_ONLY'))
                with self.lock:self.tests['walletAdapter']='PASSED_8_TESTS'
                self.command('SDK compatibility',['bash',str(KIT/'tests/sdk-preflight.sh'),str(app),str(first/'upstream'),str(evidence)],required_markers=('GHOST_V48B1_HOST_REGRESSIONS PASS','GHOST_V48B1_TRANSFER_METHOD_STATUS PRESENT','GHOST_V48B1_COMPATIBILITY_PREFLIGHT_COMPLETE_LOCAL_ONLY'))
                with self.lock:self.tests['sdkCompatibility']='PASSED_IMPORTS_AND_40_HOST_TESTS'
                need(not (self.gate/'stop').exists(),'Operator stopped before fixture')
                env={**os.environ,'GHOST_V48_BROWSER_GATE':str(self.gate),'GHOST_V48_EXTENSION_PAYER':self.payer}
                self.command('Local extension runtime',['bash',str(KIT/'runtime/run-extension-local.sh'),*[str(p) for p in (w,first,v4,app,runtime)]],env=env,required_markers=('GHOST_V48_ACK_LOSS_EXTENSION_RUNTIME_PASSED_LOCAL_ONLY',))
            else:self.commands(self)
            with self.lock:
                need(self.approved==12 and len(self.finalized)==12 and self.workspace is not None and self.buy_authorized,'Incomplete local wallet sequence')
                for i in range(1,13):
                    req=valid_wallet_request(read_json(self.gate/f'request-{i:02}.json'),i,self.payer);d=read_json(self.gate/f'decision-{i:02}.json')
                    need(set(d)=={'schema','id','messageSha256','decision','signedWire'} and d['schema']=='GHOST_V48_EXTENSION_DECISION_1' and d['id']==req['id'] and d['messageSha256']==req['messageSha256'] and d['decision']=='approve','Review evidence differs');canonical_wire(d['signedWire'])
                data=read_json(self.workspace/'evidence/v47-runtime.json');summary=expected_result(data,self.payer)
                need(all(a['signature']==b['signature'] for a,b in zip(self.finalized,data['receipts'])),'Runtime receipts differ')
                self.result={**summary,'result':'PASSED_LOCAL_BROWSER_EXTENSION_RUNTIME' if self.commands is None else 'TEST_DOUBLE_ONLY','runtimeEvidence':str(self.workspace/'evidence/v47-runtime.json')}
                write_once(self.directory/'result.json',self.result);self.status='PASSED';self.stage='Local wallet signatures, native settlement and deliberately lost acknowledgement recovery matched'
                print('GHOST_V48_ACK_LOSS_BROWSER_EXTENSION_RUNTIME_PASSED_LOCAL_ONLY' if self.commands is None else 'GHOST_V48_EXTENSION_TEST_DOUBLE_COMPLETE',flush=True)
        except Exception as e:
            with self.lock:self.status='STOPPED';self.stage='Stopped; preserve evidence and reconcile before retry';self.error=str(e)[:180] if isinstance(e,ValueError) else type(e).__name__
            print('GHOST_V48_EXTENSION_RUN_STOPPED; preserve private logs. No release authorization.',flush=True)
        finally:print('Evidence directory: '+str(self.directory),flush=True)

def serve(run,bundle,port=0):
    token=secrets.token_urlsafe(24)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def reply(self,status,data,ctype='application/json; charset=utf-8'):
            self.send_response(status);self.send_header('Content-Type',ctype);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.send_header('Referrer-Policy','no-referrer');self.send_header('X-Content-Type-Options','nosniff');self.send_header('X-Frame-Options','DENY');self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");self.end_headers();self.wfile.write(data)
        def json(self,status,obj):self.reply(status,json.dumps(obj).encode())
        def route(self):
            host=f'127.0.0.1:{self.server.server_port}';need(self.client_address[0]=='127.0.0.1' and self.headers.get('Host')==host,'Loopback host required');prefix='/'+token+'/';need(self.path.startswith(prefix),'Unknown session');return self.path[len(prefix):],'http://'+host
        def do_GET(self):
            try:
                route,_=self.route()
                if route=='state':self.json(200,run.state());return
                assets={'':(HERE/'index.html','text/html'),'create':(HERE/'index.html','text/html'),'token':(HERE/'index.html','text/html'),'routes.js':(HERE/'routes.js','text/javascript'),'app.js':(HERE/'app.js','text/javascript'),'wallet.js':(bundle,'text/javascript'),'style.css':(HERE/'style.css','text/css')}
                if route not in assets:self.json(404,{'error':'Not found'});return
                f,typ=assets[route];self.reply(200,f.read_bytes(),typ+'; charset=utf-8')
            except (ValueError,OSError):self.json(403,{'error':'Local session unavailable'})
        def do_POST(self):
            try:
                route,origin=self.route();need(self.headers.get('Origin')==origin and self.headers.get('Content-Type')=='application/json','Same-origin JSON required')
                n=int(self.headers.get('Content-Length','0'));need(0<n<=8192,'Invalid body length');body=json.loads(self.rfile.read(n))
                if route=='create/start':run.start(body)
                elif route=='decision':run.decide(body)
                elif route=='token/buy':run.authorize_buy(body)
                else:raise ValueError('Unknown action')
                self.json(200,run.state())
            except (ValueError,TypeError,KeyError,OSError):self.json(409,{'error':'Request refused; no automatic retry'})
    server=ThreadingHTTPServer(('127.0.0.1',port),Handler);server.daemon_threads=True;return server,f'http://127.0.0.1:{server.server_port}/{token}/'

def main():
    os.umask(0o077);p=argparse.ArgumentParser(description=__doc__);p.add_argument('paths',nargs=6);args=p.parse_args();paths=[Path(a).resolve(strict=True) for a in args.paths]
    directory=Path(tempfile.mkdtemp(prefix='ghost-v48-browser.',dir=Path.home()/'ghost-dev-gates'));bundle=directory/'wallet.js';app=paths[3]
    # Verify existing reviewed application sources and exact SDK pins before
    # bundling. This installs only absent overlay files, never npm dependencies.
    import runpy
    runpy.run_path(str(KIT/'runtime/prepare-extension-runtime.py'))['verify_app'](app)
    subprocess.run(['node',str(app/'ops/ghost-v48/build-extension-browser.mjs'),str(bundle)],cwd=app,check=True,env={**os.environ,'NODE_ENV':'production'})
    run=WalletRun(directory,paths);server,url=serve(run,bundle)
    print('Open this local Ember route acceptance page:\n'+url+'create',flush=True)
    print('Use a disposable localnet wallet with explicit version-1 support; no personal wallet or real assets. Production BLOCKED.',flush=True)
    try:server.serve_forever(poll_interval=.25)
    except KeyboardInterrupt:run.stop();print('\nStopping at the next safe approval boundary. Preserve evidence; never resubmit an unknown transaction.',flush=True)
    finally:server.server_close();
if __name__=='__main__':main()
