#!/usr/bin/env python3
"""One fixed local synthetic acceptance run. No generic RPC, signing service,
wallet import, private proof data, transaction upload, or public network route."""
import argparse
import hashlib
import json
import os
import re
import secrets
import stat
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
KIT = HERE.parent
STEPS = [(op, step) for op, end in [('genesis', 'bind'), ('buy', 'settle')]
         for step in ['open', 'append-0', 'append-640', 'append-1280', 'seal', end]]
B58 = re.compile(r'[1-9A-HJ-NP-Za-km-z]{32,44}')
HEX = re.compile(r'[0-9a-f]{64}')
BASELINE = {'v47-runtime.json': '789c502f2ec240a3c9156e24fdc788aca123af413c47c092c2d571b7ee3ac4d3',
            'application-runtime.log': 'b2babd63e1fd933dc10409f635e794c019a4b5af95de5b17ff652ba87bea12f3'}


def need(ok, message):
    if not ok:
        raise ValueError(message)


def read_json(p):
    fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, 'rb') as f:
        s = os.fstat(f.fileno())
        need(stat.S_ISREG(s.st_mode) and s.st_uid == os.getuid() and s.st_mode & 0o077 == 0 and s.st_size <= 32768, 'Unsafe private record')
        return json.load(f)


def write_once(p, obj):
    fd, name = tempfile.mkstemp(prefix='.tmp-', dir=p.parent)
    try:
        with os.fdopen(fd, 'w') as f:
            json.dump(obj, f, sort_keys=True)
            f.write('\n'); f.flush(); os.fsync(f.fileno())
        os.link(name, p)
    finally:
        Path(name).unlink(missing_ok=True)


def valid_request(r, i):
    op, step = STEPS[i-1]
    tag = 'GHLPRFO4' if step == 'open' else 'GHLPRFA4' if step.startswith('append-') else 'GHLPRFS4' if step == 'seal' else 'GHLINIT4' if step == 'bind' else 'GHPUBL4!'
    need(type(r) is dict and set(r) == {'schema','id','operation','step','market','feePayer','signers','messageSha256','tag'}, 'Invalid review fields')
    need(r['schema'] == 'GHOST_V48_BROWSER_REVIEW_1' and r['id'] == f'{i:02}' and (r['operation'], r['step']) == (op, step) and r['tag'] == tag, 'Unexpected review sequence')
    need(all(isinstance(r[k], str) and B58.fullmatch(r[k]) for k in ('market','feePayer')), 'Invalid address')
    need(isinstance(r['messageSha256'], str) and HEX.fullmatch(r['messageSha256']), 'Invalid digest')
    a = r['signers']; count = 3 if (op,step)==('genesis','bind') else 2
    need(type(a) is list and len(a) == count and all(isinstance(s,str) and B58.fullmatch(s) for s in a) and len(set(a))==count and r['feePayer'] in a, 'Invalid signer set')
    return r


def expected_result(r):
    expected = {'result':'PASSED_LOCAL_V48_TS_RESTART_RUNTIME', 'scope':'FIXED_SYNTHETIC_LOCAL_GENESIS_AND_FIRST_BUY', 'proofsGeneratedAndVerified':2, 'finalizedCoordinatorTransactions':12, 'version':'1','tokensRaw':'3223654693883','principalLamports':'97000000','feeLamports':'3000000','creatorDue':'900000','platformDue':'2100000','browserReview':'EXPLICIT_LOCAL_SYNTHETIC_STEP_APPROVALS','browserReviews':12,'browserWallet':'NOT_EXERCISED_EPHEMERAL_FIXTURE_SIGNERS','typescriptNativePlanGeneration':'EXERCISED_PINNED_TYPESCRIPT_SDK','nativePlannerProof':'EXERCISED_PINNED_TYPESCRIPT_SDK','fundingEnrollment':'RUST_BOOTSTRAP_FRESH_SYNTHETIC_ROLES','liveRecoveryReads':12,'independentRecoveryReads':12,'permanentLiquidityLock':'NOT_ESTABLISHED','production':'BLOCKED','release':'BLOCKED'}
    need(all(r.get(k)==v for k,v in expected.items()),'Runtime evidence differs from required acceptance')
    receipts=r.get('receipts',[])
    need(len(receipts)==12 and [(x.get('operation'),x.get('step')) for x in receipts]==STEPS and len({x.get('signature') for x in receipts})==12 and all(type(x.get('slot')) is int and x['slot']>=0 for x in receipts),'Invalid finalized receipt sequence')
    need(all(a['slot']<=b['slot'] for a,b in zip(receipts,receipts[1:])),'Finalized receipts out of order')
    return expected


class Run:
    def __init__(self, directory, paths, *, commands=None):
        self.directory=directory; self.gate=directory/'gate'; self.gate.mkdir(mode=0o700)
        self.paths=paths; self.lock=threading.RLock(); self.thread=None; self.process=None
        self.status='READY'; self.stage='Waiting for your explicit start'; self.error=None; self.result=None; self.approved=0; self.finalized=[]; self.workspace=None; self.tests={}
        # commands only for test harness injection, never from HTTP or CLI
        self.commands=commands
    def pending(self):
        for i in range(1,13):
            p=self.gate/f'request-{i:02}.json'; d=self.gate/f'decision-{i:02}.json'
            if p.exists() and not d.exists():
                if i!=len(self.finalized)+1 or self.approved!=len(self.finalized):return None
                return valid_request(read_json(p),i)
        return None
    def state(self):
        with self.lock:
            pending=self.pending() if self.status=='RUNNING' else None
            return {'status':self.status,'stage':self.stage,'pending':pending,'approved':self.approved,'finalized':list(self.finalized),'error':self.error,'result':self.result,'tests':dict(self.tests),'production':'BLOCKED'}
    def start(self):
        with self.lock:
            need(self.status=='READY','This run cannot be started again')
            self.status='RUNNING'; self.stage='Validating retained baseline and installed application'; self.thread=threading.Thread(target=self.work,daemon=False); self.thread.start()
    def decide(self,body):
        with self.lock:
            need(self.status=='RUNNING','Run is not accepting decisions')
            r=self.pending();need(r is not None,'No current review')
            need(int(r['id'])==len(self.finalized)+1 and self.approved==len(self.finalized),'Previous transaction must be finalized first')
            need(type(body) is dict and set(body)=={'id','messageSha256','decision'},'Invalid decision fields')
            need(body['id']==r['id'] and body['messageSha256']==r['messageSha256'] and body['decision'] in ('approve','reject'),'Stale or mismatched review')
            write_once(self.gate/f"decision-{r['id']}.json", {'schema':'GHOST_V48_BROWSER_DECISION_1',**body})
            if body['decision']=='approve':self.approved+=1;self.stage='Exact message approved; waiting for finalized result'
            else:self.stage='Review rejected; stopping before signing'
    def stop(self):
        with self.lock:
            if self.status=='RUNNING':
                p=self.gate/'stop'
                try:
                    with p.open('x') as f:f.write('STOP\n')
                except FileExistsError:pass
    def log_line(self,line):
        # Only known stage/receipt markers, not arbitrary log text, reach browser.
        with self.lock:
            m=re.fullmatch(r'V47_WORKSPACE=(.+)',line)
            if m:
                p=Path(m[1]).resolve();parent=(Path.home()/'ghost-dev-gates').resolve()
                if p.parent==parent and p.name.startswith('ghost-v47-runtime.'):self.workspace=p
            if 'GHOST_V47_PROGRAM_PINS_MATCHED count=5' in line:self.stage='All five program bytecode pins matched'
            elif 'GHOST_V47_REAL_GENESIS_PROOF_GENERATED' in line:self.stage='Application genesis proof generated and verified'
            elif 'GHOST_V48_ACTUAL_TYPESCRIPT_PLAN PASS' in line:self.stage='Live TypeScript movement plan matched'
            elif 'GHOST_V48_ACTUAL_TYPESCRIPT_NATIVE_PROOF PASS' in line:self.stage='TypeScript native proof prepared'
            elif 'GHOST_V47_REAL_TRANSITION_PROOF_GENERATED' in line:self.stage='Application transition proof generated and verified'
            elif 'GHOST_V47_PROVER_STAGE xark-prove' in line:self.stage='Generating application proof locally'
            m=re.fullmatch(r'GHOST_V47_FINALIZED operation=(genesis|buy) step=([a-z0-9-]+) signature=([1-9A-HJ-NP-Za-km-z]{64,100})',line)
            if m:
                op,step,sig=m.groups();i=len(self.finalized)
                need(i<12 and (op,step)==STEPS[i] and self.approved>=i+1,'Finality appeared without matching approval sequence')
                self.finalized.append({'operation':op,'step':step,'signature':sig});self.stage='Finalized local receipt matched'
    def command(self,name,argv,env=None,cwd=None,required_markers=()):
        with self.lock:self.stage=name
        log=self.directory/(name.replace(' ','-').lower()+'.log')
        with log.open('x') as f:
            # Never source .env. Existing FIX9 additionally uses env -i.
            self.process=subprocess.Popen(argv,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,errors='replace',env=env,cwd=cwd,bufsize=1,start_new_session=True)
            try:
                protocol_error=None; observed_markers=set()
                for line in self.process.stdout:
                    f.write(line);f.flush()
                    for marker in required_markers:
                        if marker in line:observed_markers.add(marker)
                    if protocol_error is None:
                        try:self.log_line(line.strip())
                        except Exception as e:
                            protocol_error=e;self.stop()  # Drain the child until it stops safely.
                rc=self.process.wait()
                if protocol_error is not None:raise protocol_error
                need(rc==0,name+' stopped; inspect private log')
                need(observed_markers==set(required_markers),name+' missing required acceptance markers')
            finally:
                # A logging exception requests a stop at the next review, never a resend.
                if self.process.poll() is None:
                    self.stop();self.process.wait()
                self.process=None
    def work(self):
        try:
            if self.commands is None:
                w,first,v4,app,runtime,evidence=self.paths
                for name,h in BASELINE.items():need(hashlib.sha256((evidence.parent/name).read_bytes()).hexdigest()==h,'Retained V4.7 baseline hash differs')
                self.command('Wallet regression',['bash',str(KIT/'tests/wallet-preflight.sh'),str(app),str(evidence)],required_markers=('GHOST_V48A_WALLET_ADAPTER_TESTS 8/8','GHOST_V48A_OFFLINE_WALLET_PREFLIGHT_PASSED_LOCAL_ONLY'))
                with self.lock:self.tests['walletAdapter']='PASSED_8_TESTS'
                self.command('SDK compatibility',['bash',str(KIT/'tests/sdk-preflight.sh'),str(app),str(first/'upstream'),str(evidence)],required_markers=('GHOST_V48B1_HOST_REGRESSIONS PASS','GHOST_V48B1_TRANSFER_METHOD_STATUS PRESENT','GHOST_V48B1_COMPATIBILITY_PREFLIGHT_COMPLETE_LOCAL_ONLY'))
                with self.lock:self.tests['sdkCompatibility']='PASSED_IMPORTS_AND_40_HOST_TESTS'
                need(not (self.gate/'stop').exists(),'Operator stopped before fixture')
                env={**os.environ,'GHOST_V48_BROWSER_GATE':str(self.gate)}
                self.command('Local runtime',['bash',str(KIT/'runtime/run-local.sh'),*[str(p) for p in (w,first,v4,app,runtime)]],env=env,required_markers=('GHOST_V48_TYPESCRIPT_RESTART_RUNTIME_PASSED_LOCAL_ONLY',))
            else:
                self.commands(self)
            with self.lock:
                need(self.approved==12 and self.pending() is None and len(self.finalized)==12 and self.workspace is not None,'Incomplete actual browser approval or finalized sequence')
                for i in range(1,13):
                    req=valid_request(read_json(self.gate/f'request-{i:02}.json'),i);d=read_json(self.gate/f'decision-{i:02}.json')
                    need(d=={'schema':'GHOST_V48_BROWSER_DECISION_1','id':req['id'],'messageSha256':req['messageSha256'],'decision':'approve'},'Review evidence differs')
                data=read_json(self.workspace/'evidence/v47-runtime.json');summary=expected_result(data)
                need(all(a['signature']==b['signature'] for a,b in zip(self.finalized,data['receipts'])),'Runtime evidence receipts differ')
                self.result={**summary,'result':'PASSED_LOCAL_BROWSER_REVIEWED_TYPESCRIPT_RESTART_RUNTIME' if self.commands is None else 'TEST_DOUBLE_ONLY','sdkPlannerRegression':'LIVE_TYPESCRIPT_PATH_EXERCISED_UPSTREAM_VITEST_NOT_RUN','realBrowserExtension':'NOT_EXERCISED','legacyEmberButtons':'UNCHANGED','interruptedBrowserRecovery':'NOT_EXERCISED','runtimeEvidence':str(self.workspace/'evidence/v47-runtime.json')}
                write_once(self.directory/'result.json',self.result);self.status='PASSED';self.stage='TypeScript-planned local settlement and independent recovery matched'; print('GHOST_V48_BROWSER_REVIEWED_TYPESCRIPT_RESTART_PASSED_LOCAL_ONLY' if self.commands is None else 'GHOST_V48_BROWSER_TEST_DOUBLE_COMPLETE',flush=True)
        except Exception as e:
            # Fixed bounded error messages. Never print raw proof, stack or key data.
            with self.lock:
                self.status='STOPPED';self.stage='Stopped; preserve evidence and reconcile before any retry';self.error=str(e)[:180] if isinstance(e,ValueError) else type(e).__name__
            print('GHOST_V48_BROWSER_RUN_STOPPED; preserve private logs. No release authorization.',flush=True)
        finally:print('Evidence directory: '+str(self.directory),flush=True)


def serve(run, port=0):
    token=secrets.token_urlsafe(24)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def reply(self,status,data,ctype='application/json; charset=utf-8'):
            self.send_response(status);self.send_header('Content-Type',ctype);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.send_header('Referrer-Policy','no-referrer');self.send_header('X-Content-Type-Options','nosniff');self.send_header('X-Frame-Options','DENY');self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");self.end_headers();self.wfile.write(data)
        def json(self,status,obj):self.reply(status,json.dumps(obj).encode())
        def route(self):
            host=f'127.0.0.1:{self.server.server_port}'
            need(self.client_address[0]=='127.0.0.1' and self.headers.get('Host')==host,'Loopback host required')
            prefix='/'+token+'/'
            need(self.path.startswith(prefix),'Unknown session')
            return self.path[len(prefix):], 'http://'+host
        def do_GET(self):
            try:
                route,_=self.route()
                if route=='state':self.json(200,run.state());return
                file={'':'index.html','app.js':'app.js','style.css':'style.css'}.get(route)
                if file is None:self.json(404,{'error':'Not found'});return
                typ={'index.html':'text/html; charset=utf-8','app.js':'text/javascript; charset=utf-8','style.css':'text/css; charset=utf-8'}[file]
                self.reply(200,(HERE/file).read_bytes(),typ)
            except (ValueError,OSError):self.json(403,{'error':'Local session unavailable'})
        def do_POST(self):
            try:
                route,origin=self.route();need(self.headers.get('Origin')==origin and self.headers.get('Content-Type')=='application/json','Same-origin JSON required')
                n=int(self.headers.get('Content-Length','0'));need(0<n<=1024,'Invalid body length');body=json.loads(self.rfile.read(n))
                if route=='start':need(body=={},'Unexpected start payload');run.start()
                elif route=='decision':run.decide(body)
                else:raise ValueError('Unknown action')
                self.json(200,run.state())
            except (ValueError,TypeError,KeyError,OSError):self.json(409,{'error':'Request refused; refresh current state. Do not retry a transaction.'})
    server=ThreadingHTTPServer(('127.0.0.1',port),Handler);server.daemon_threads=True
    return server, f'http://127.0.0.1:{server.server_port}/{token}/'


def main():
    os.umask(0o077);p=argparse.ArgumentParser(description=__doc__);p.add_argument('paths',nargs=6);args=p.parse_args()
    paths=[Path(a).resolve(strict=True) for a in args.paths]
    directory=Path(tempfile.mkdtemp(prefix='ghost-v48-browser.',dir=Path.home()/'ghost-dev-gates'))
    run=Run(directory,paths);server,url=serve(run)
    print('Open this local acceptance page in your browser:\n'+url,flush=True)
    print('Only disposable fixture signers. No personal wallet. Review each step within 60 seconds. Production BLOCKED.',flush=True)
    try:server.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        run.stop()
        print('\nStopping at the next safe approval boundary. Preserve evidence; never resubmit an unknown transaction.',flush=True)
        if run.thread:run.thread.join()
    finally:server.server_close()

if __name__=='__main__':main()
