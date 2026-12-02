"""Exercise the local controller and actual Node gate over localhost HTTP.
Test-double receipts only; no real browser, ledger, proof or signer.
"""
import importlib.util
import os
import tempfile
import threading
import json
import time
import http.client
from urllib.parse import urlsplit
from pathlib import Path

KIT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('v48controller', KIT/'ember-local/controller.py')
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
os.umask(0o077)
import sys
WEB=Path(sys.argv[1]).resolve(strict=True)

def commands(run):
    run.command('Test double',['node',str(KIT/'tests/extension-controller-fixture.mjs'),str(run.gate),run.payer])
    d=run.directory/'mock-runtime';(d/'evidence').mkdir(parents=True,mode=0o700)
    r={'result':'PASSED_LOCAL_V48_SDK_OWNED_LIFECYCLE','scope':'FIXED_SYNTHETIC_LOCAL_GENESIS_AND_FIRST_BUY','proofsGeneratedAndVerified':2,'finalizedCoordinatorTransactions':12,'version':'1','tokensRaw':'3223654693883','principalLamports':'97000000','feeLamports':'3000000','creatorDue':'900000','platformDue':'2100000','browserReview':'EXPLICIT_LOCAL_V1_WALLET_SIGNATURES','browserReviews':12,'browserWallet':'EXERCISED_LOCAL_V1_FEE_PAYER','typescriptNativePlanGeneration':'EXERCISED_PINNED_TYPESCRIPT_SDK','nativePlannerProof':'EXERCISED_PINNED_TYPESCRIPT_SDK','fundingEnrollment':'EXERCISED_PINNED_TYPESCRIPT_SDK','liveRecoveryReads':12,'independentRecoveryReads':12,'permanentLiquidityLock':'NOT_ESTABLISHED','production':'BLOCKED','release':'BLOCKED','browserWalletSignatures':12,'executionPayer':run.payer,'explicitCreateAndBuy':True,'interruptedSenderMatches':1,'interruptedBrowserRecovery':'GENESIS_SENDER_ACK_DISCARDED_SIGKILL_RECOVERED','uncertainSendRecovery':'DISCARDED_LOCAL_ACK_FINALIZED_EXACT_WIRE_NO_RESUBMIT','legacyEmberButtons':'UNCHANGED','receipts':[dict(x,slot=i+1) for i,x in enumerate(run.finalized)]}
    f={'state':'SDK_FUNDING_SEQUENCE_MATCHED_LOCAL_ONLY','scope':'LOCAL_SYNTHETIC_ATOMIC_FUNDING_ONLY','sdkFunding':'EXERCISED_PINNED_TYPESCRIPT_SDK','privateRoleKeys':'NOT_EXPORTED','production':'BLOCKED','release':'BLOCKED','enrollments':3,'fundingTransactions':2,'receiptCount':3,'supply':'1000000000000000','quote':'100000000','mintAuthorityRevoked':True,'settlement':'EXERCISED_SAME_SDK_CUSTODY','originalEmberRoutes':'UNCHANGED','bootstrap':'RUST_LOCAL_SETUP_ONLY','membershipSlot':0,'treeId':0,'owners':['B'*44,'C'*44,'D'*44],'anchors':['a'*64,'b'*64]}
    for i,k in enumerate(('market','mint','ring','tree','funder','source','vault','registry','writer','servicePublicKey')):f[k]='EFGHJKLMNP'[i]*44
    r.update({'fundingMarket':f['market'],'fundingMint':f['mint'],'fundingRing':f['ring'],'fundingOwners':f['owners'],'fundingAnchors':f['anchors'],'privateRoleKeys':'NOT_EXPORTED','head':'e'*64})
    c.write_once(d/'evidence/v48-sdk-owned-funding.json',f);c.write_once(d/'evidence/v47-runtime.json',r);run.workspace=d

def until(fn):
    for _ in range(500):
        x=fn()
        if x:return x
        time.sleep(.025)
    raise AssertionError('Test condition timed out')

def test(mode):
    with tempfile.TemporaryDirectory(prefix='v48-protocol-test-') as name:
        bundle=Path(name)/'wallet.js';bundle.write_text('// test double');assets=Path(name)/'pages';report=c.builder.build(WEB,assets);r=c.EmberRun(Path(name),[],commands=commands,build_report=report);srv,url=c.serve(r,bundle,assets)
        t=threading.Thread(target=srv.serve_forever,daemon=True);t.start()
        u=urlsplit(url);origin=f'http://{u.netloc}'
        def req(route,body=None,origin_override=None,fullpath=False):
            conn=http.client.HTTPConnection(u.hostname,u.port,timeout=3)
            headers={} if body is None else {'Content-Type':'application/json','Origin':origin_override or origin}
            try:
                conn.request('GET' if body is None else 'POST',route if fullpath else u.path+route,body=None if body is None else json.dumps(body),headers=headers)
                response=conn.getresponse();data=response.read()
                return response.status,data
            finally:conn.close()
        def state():
            code,data=req('create/state');assert code==200;return json.loads(data)
        try:
            assert all(req(route)[0]==200 for route in ('','create','token','routes.js','entry.js','style.css','app.css','market.css','ember.css','local.css','ghost.svg'))
            assert req('state')[0]==404 and req('build.json')[0]==404 and req('src/pages/create.ts')[0]==404 and req('api/helius',{})[0]==409
            assert req('create/buy',{})[0]==409 and req('token/start',{})[0]==409 and req('start',{})[0]==409
            assert state()['status']=='READY'
            assert req('create/start',{},origin_override='https://example.invalid')[0]==409
            assert req('/bad/state',fullpath=True)[0]==403
            body={'payer':'A'*44,'disposableLocalOnly':True}
            assert req('create/start',body)[0]==200 and req('create/start',body)[0]==409
            assert req('token/buy',{'amountLamports':'100000000'})[0]==409
            assert req('sendTransaction',{})[0]==409
            if mode=='reject':
                p=until(lambda:state()['pending']);assert req('create/decision',{'id':p['id'],'messageSha256':p['messageSha256'],'decision':'reject'})[0]==200
                until(lambda:state()['status']=='STOPPED');assert r.approved==0 and not r.finalized and not (Path(name)/'result.json').exists()
                print('PASS rejection stops before any receipt')
            else:
                for i in range(1,13):
                    if i==7:
                        until(lambda:state()['buyReady']);assert req('token/buy',{'amountLamports':'1'})[0]==409
                        assert req('token/buy',{'amountLamports':'100000000'})[0]==200 and req('token/buy',{'amountLamports':'100000000'})[0]==409
                    p=until(lambda:state()['pending']);assert p['id']==f'{i:02}' and p['wire']=='AQID' and 'secret' not in p
                    bad={'id':p['id'],'messageSha256':'f'*64,'decision':'approve'};route='create/decision' if i<=6 else 'token/decision';other='token/decision' if i<=6 else 'create/decision'
                    assert req(route,bad)[0]==409
                    good={'id':p['id'],'messageSha256':p['messageSha256'],'decision':'approve','signedWire':'AQID'};assert req(other,good)[0]==409 and req('decision',good)[0]==409
                    assert req(route,good)[0]==200
                    assert req(route,good)[0]==409
                    until(lambda:len(state()['finalized'])>=i)
                until(lambda:state()['status']=='PASSED');assert r.approved==12 and len(r.finalized)==12
                assert json.loads((Path(name)/'result.json').read_text())['result']=='TEST_DOUBLE_ONLY'
                result=json.loads((Path(name)/'ember-result.json').read_text());assert result['result']=='TEST_DOUBLE_ONLY' and result['routeBoundDecisions']==12 and result['routeEvents']==14 and result['publicRoutes']=='UNCHANGED'
                assert c.validate_routes(r.route_events,r.gate,r.payer)
                wrong=[dict(x) for x in r.route_events];wrong[1]['page']='token'
                try:c.validate_routes(wrong,r.gate,r.payer);raise AssertionError('Cross-route evidence accepted')
                except ValueError:pass
                print('PASS 12 reviewed messages, 12 test-double receipts, stale digest, duplicate start/approval, wrong-origin and unknown route rejection')
        finally:
            r.stop();srv.shutdown();srv.server_close();t.join()
            if r.thread:r.thread.join(timeout=15);assert not r.thread.is_alive()

for mode in ('success','reject'):test(mode)
print('GHOST_V48_EMBER_CONTROLLER_PROTOCOL_TEST_DOUBLES 2/2 PASS')
