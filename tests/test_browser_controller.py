"""Chromium exercises actual HTTP/UI and Node review gate using test-double receipts.
Requires author's Playwright + Chromium only; not run by the user's acceptance runner.
No Solana, Xark, SDK proofs or real signing are exercised here.
"""
import importlib.util
import os
import tempfile
import threading
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

KIT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('v48controller', KIT/'browser/controller.py')
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
os.umask(0o077)

def commands(run):
    run.command('Test double',['node',str(KIT/'tests/browser-fixture.mjs'),str(run.gate)])
    d=run.directory/'mock-runtime';(d/'evidence').mkdir(parents=True,mode=0o700)
    r={'result':'PASSED_LOCAL_V48_TS_RESTART_RUNTIME','scope':'FIXED_SYNTHETIC_LOCAL_GENESIS_AND_FIRST_BUY','proofsGeneratedAndVerified':2,'finalizedCoordinatorTransactions':12,'version':'1','tokensRaw':'3223654693883','principalLamports':'97000000','feeLamports':'3000000','creatorDue':'900000','platformDue':'2100000','browserReview':'EXPLICIT_LOCAL_SYNTHETIC_STEP_APPROVALS','browserReviews':12,'browserWallet':'NOT_EXERCISED_EPHEMERAL_FIXTURE_SIGNERS','typescriptNativePlanGeneration':'EXERCISED_PINNED_TYPESCRIPT_SDK','nativePlannerProof':'EXERCISED_PINNED_TYPESCRIPT_SDK','fundingEnrollment':'RUST_BOOTSTRAP_FRESH_SYNTHETIC_ROLES','liveRecoveryReads':12,'independentRecoveryReads':12,'permanentLiquidityLock':'NOT_ESTABLISHED','production':'BLOCKED','release':'BLOCKED','receipts':[dict(x,slot=i+1) for i,x in enumerate(run.finalized)]}
    c.write_once(d/'evidence/v47-runtime.json',r);run.workspace=d

def run_browser(browser,mode):
    with tempfile.TemporaryDirectory(prefix='v48-browser-test-') as name:
        r=c.Run(Path(name),[],commands=commands);srv,url=c.serve(r)
        t=threading.Thread(target=srv.serve_forever,daemon=True);t.start()
        page=browser.new_page(viewport={'width':390,'height':844});page.set_default_timeout(12000)
        try:
            page.goto(url);page.get_by_text('READY —',exact=False).wait_for();assert page.locator('#start').is_enabled()
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            # Wrong Origin and missing capability must be refused.
            wrong=page.request.post(url+'start',data={},headers={'Origin':'https://example.invalid','Content-Type':'application/json'});assert wrong.status==409
            assert page.request.get(url.rsplit('/',2)[0]+'/bad/state').status==403
            page.locator('#start').click();page.locator('#review').wait_for(state='visible')
            if mode=='reject':
                page.locator('#reject').click();page.get_by_text('STOPPED —',exact=False).wait_for();assert r.approved==0 and r.finalized==[]
                assert not (Path(name)/'result.json').exists();print('PASS browser reject stops before any receipt')
            else:
                for i in range(1,13):
                    page.wait_for_function('(i)=>document.querySelector("#review-title").textContent.startsWith(`Step ${i} of 12`)',arg=i)
                    request=r.pending();assert request and int(request['id'])==i
                    if i==1:
                        # Bad digest, duplicate start, no arbitrary transaction route.
                        headers={'Origin':url.rsplit('/',2)[0],'Content-Type':'application/json'}
                        bad=page.request.post(url+'decision',data={'id':request['id'],'messageSha256':'f'*64,'decision':'approve'},headers=headers);assert bad.status==409
                        assert page.request.post(url+'start',data={},headers=headers).status==409
                        assert page.request.post(url+'sendTransaction',data={},headers=headers).status==409
                        page.reload();page.wait_for_function('document.querySelector("#review-title").textContent.startsWith("Step 1 of 12")')
                    page.locator('#approve').click();page.wait_for_function('(i)=>document.querySelector("#progress").value>=i',arg=i)
                page.get_by_text('PASSED —',exact=False).wait_for();assert r.approved==12 and len(r.finalized)==12
                assert 'Controller test double completed' in page.locator('#result').inner_text()
                assert (Path(name)/'result.json').exists();print('PASS 12 reviewed messages, 12 test-double receipts, refresh, stale digest, duplicate start, wrong-origin and unknown route rejection')
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        finally:
            page.close();r.stop();srv.shutdown();srv.server_close();t.join()
            if r.thread:r.thread.join(timeout=15);assert not r.thread.is_alive()

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    try:
        run_browser(browser,'success');run_browser(browser,'reject')
    finally:browser.close()
print('GHOST_V48_BROWSER_CONTROLLER_TEST_DOUBLES 2/2 PASS')
