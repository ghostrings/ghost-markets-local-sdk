#!/usr/bin/env python3
"""Verify passed application sources, then prepare a new isolated synthetic ledger.
No network, no personal-wallet configuration, no prior result modification.
"""
import hashlib,json,os,re,runpy,shutil,stat,sys,tempfile,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parent
ARCHIVE_SHA='9e26c555238fad5a95b0cd5d77ad7a8fad04c246f28db803e3d44d9b74c9207e'
FIX1_SHA='0b159365b2b6078de294f177df3cb24c8f8be8b0828ad7c7c5cde48120b73a2b'
BASE_HARNESS_SHA='ab0b6862ce1c556a7472cb4bd1ddaeabdca9bf158e8a465efae245f9b8e0a4e1'
def need(ok,msg):
 if not ok: raise ValueError(msg)
def sha(f):
 with f.open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
def manifest(p):
 lines=p.read_text().splitlines();result={}
 for line in lines:
  m=re.fullmatch(r'([0-9a-f]{64})  (.+)',line);need(m is not None,'invalid manifest line');h,n=m.groups();n=n.removeprefix('./');q=Path(n);need(not q.is_absolute() and '..' not in q.parts and n not in result,'invalid manifest path');result[n]=h
 return result
def compare(root,n,h):
 p=root/n;need(p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(root) and sha(p)==h,'source differs: '+n)
def verify_app(app):
 ref=ROOT/'reference/V45-SHA256SUMS.txt';need((app/'GHOST-V45-SHA256SUMS').read_bytes()==ref.read_bytes(),'wrong V45 application baseline')
 for n,h in manifest(ref).items():
  if n in ('package.json','package-lock.json'):continue
  compare(app,n,FIX1_SHA if n=='shared/src/privacy.ts' else h)
 for n,h in manifest(ROOT/'reference/V46-SHA256SUMS.txt').items():
  if n.startswith('overlay/'):compare(app,n[len('overlay/'):],h)
 need((app/'build/server/src/index.js').is_file(),'use the application workspace whose build passed')
 for name,version in [('@heliuslabs/spr','0.9.0-alpha'),('@heliuslabs/zolana-custom-rings','0.1.0-alpha')]:
  m=json.loads((app/'node_modules'/name/'package.json').read_text());need(m['name']==name and m['version']==version,'SDK version differs: '+name)
 # Preserve the FIX3 connector and all original manifest-pinned sources.
 for n in ('ops/ghost-v47/run-runtime-diagnostics.mjs','ops/ghost-v47/run-runtime-proof-diagnostics.mjs','ops/ghost-v47/worker-diagnostics.py','server/src/ghost-v4-private/worker-v47-diagnostics.mjs','ops/ghost-v47/run-runtime-fix8.mjs','ops/ghost-v47/worker-fix8.py','ops/ghost-v47/worker-fix8-diagnostics.py','server/src/ghost-v4-private/worker-v47-fix8.mjs','ops/ghost-v47/run-runtime-fix9.mjs','ops/ghost-v47/worker-fix9.py','ops/ghost-v47/worker-fix9-diagnostics.py','server/src/ghost-v4-private/worker-v47-fix9.mjs','ops/ghost-v47/browser-review-v48.mjs','ops/ghost-v47/run-runtime-v48-browser.mjs'):
  src=ROOT/'overlay'/n;dst=app/n
  need(dst.parent.resolve().is_relative_to(app) and not dst.is_symlink(),'unsafe connector path')
  if dst.exists():need(sha(dst)==sha(src),'different diagnostic connector exists: '+n)
  else:
   dst.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
   with dst.open('xb') as f:f.write(src.read_bytes())
 # The actual installed SDKs must be the exact distributions supplied for
 # this integration. Do not install dependencies or repin on mismatch.
 for n,h in json.loads((ROOT/'reference/application-source-pins.json').read_text()).items():compare(app,n,h)
 count=0
 for spec in json.loads((ROOT/'reference/sdk-content-pins.json').read_text()):
  compare(app,'vendor/ghost-v4-sdk/'+spec['archive'],spec['archiveSha256'])
  sdk_root=app/'node_modules'/spec['name'];need(sdk_root.resolve().is_relative_to(app),'SDK outside app')
  for n,h in spec['files'].items():compare(sdk_root.resolve(),n,h);count+=1
 need(count==592,'unexpected SDK content pin inventory')
 # Install only new overlay files; existing files must match exactly.
 for src in sorted((ROOT/'overlay').rglob('*')):
  if not src.is_file():continue
  n=src.relative_to(ROOT/'overlay');dst=app/n
  need(dst.parent.resolve().is_relative_to(app) and not dst.is_symlink(),'unsafe connector target')
  if dst.exists():need(sha(dst)==sha(src),'different installed connector: '+str(n))
  else:
   dst.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
   with dst.open('xb') as f:f.write(src.read_bytes())
 print('GHOST_V48_SDK_DISTRIBUTION_PINS PASS count='+str(count),file=sys.stderr)
 return app/'protocol/ghost-v4-native/passing-atomic-funding.zip' 
def token_artifact(w):
 # Use the retained, previously sealed ELF, not a bytecode hash learned from RPC.
 matches={}
 for d in sorted(w.glob('master-regression-v45-fix1.*')):
  m=d/'evidence/v45-fix1-results.sha256';p=d/'token.so';report=d/'evidence/gate-status.json'
  if not (m.is_file() and p.is_file() and report.is_file()):continue
  record=json.loads(report.read_text())
  if record.get('signed_default_custody')!='PASSED_LOCAL' or record.get('release')!='BLOCKED':continue
  pins=manifest(m);h=pins.get('token.so')
  if h and not p.is_symlink() and sha(p)==h and p.stat().st_size<=4*1024*1024:
   with p.open('rb') as f:need(f.read(4)==b'\x7fELF','not a token ELF')
   matches[h]=p.resolve(strict=True)
 need(len(matches)==1,'no unique prior sealed SPL Token ELF; preserve evidence and identify the correct retained artifact')
 token=next(iter(matches.values()))
 # FIX3: the exact artifact hash and size are independently confirmed by the
 # retained V45 regression evidence and operator preflight, not RPC.
 need(token.stat().st_size==134080 and sha(token)=='7b44674b9704fa7640fbebfac68389f338b500b8c2bc29175c27ed66838b5a3c','retained SPL Token artifact differs from FIX3 reviewed pin')
 return token
def stage(w,first,v4,app,runtime):
 archive=verify_app(app);need(sha(archive)==ARCHIVE_SHA,'atomic-funding archive differs')
 cfg=json.loads((runtime/'runtime.json').read_text());need(cfg['scope']=='SEEDED_LOCAL_TEST_ONLY' and (runtime/'bin/ghost_v4_application_witness').is_file(),'compiled local worker missing')
 need(runtime.stat().st_uid==os.getuid() and runtime.stat().st_mode&0o077==0,'runtime is not private')
 token=token_artifact(w)
 run=Path(tempfile.mkdtemp(prefix='ghost-v47-runtime.',dir=Path.home()/'ghost-dev-gates'))
 try:
  prefix='ghost-v4-local-atomic-funding/'
  with zipfile.ZipFile(archive) as z:
   need(z.testzip() is None,'atomic archive corrupt')
   for info in z.infolist():
    n=info.filename;need(n.startswith(prefix),'unexpected archive entry');relative=Path(n[len(prefix):]);need(not relative.is_absolute() and '..' not in relative.parts and not stat.S_ISLNK(info.external_attr>>16),'invalid archive entry')
    p=run/relative
    if info.is_dir():p.mkdir(mode=0o700,parents=True,exist_ok=True)
    else:
     p.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
     with p.open('xb') as f:f.write(z.read(info))
     p.chmod(0o700 if p.suffix=='.sh' else 0o600)
  for n,h in manifest(run/'SHA256SUMS').items():compare(run,n,h)
  helper=runpy.run_path(str(run/'prepare.py'));report=helper['verify'](first,v4)
  need(report['first_buy']=='OBSERVED_PASS','baseline not verified')
  for name in ('evidence','local-home','program/keys'):(run/name).mkdir(mode=0o700)
  (run/'upstream').symlink_to(first/'upstream',target_is_directory=True)
  for kind in ('genesis','transition'):
   src=first/'program/keys'/f'{kind}.vk';need(src.read_bytes()==(runtime/'keys'/f'{kind}.vk').read_bytes(),'worker and native verifier key differ')
   shutil.copyfile(src,run/'program/keys'/f'{kind}.vk')
  shutil.copyfile(first/'program/Cargo.lock',run/'program/Cargo.lock')
  (run/'evidence/baseline.json').write_text(json.dumps(report,sort_keys=True)+'\n')
  harness=run/'harness/lifecycle.rs';need(sha(harness)==BASE_HARNESS_SHA,'original harness differs')
  # Only the host test harness changes. All coordinator, native and circuit code remains exact.
  harness.write_bytes((ROOT/'reference/bootstrap-prefix.rs.txt').read_bytes()+(ROOT/'reference/extension-ack-loss-bridge-tail.rs.txt').read_bytes())
  # Print machine-readable paths; no opening, key or private evidence contents.
  return run,token
 except BaseException:
  print('Private bootstrap workspace preserved: '+str(run),file=sys.stderr);raise
if __name__=='__main__':
 os.umask(0o077)
 try:
  need(len(sys.argv)==6,'expected W FIRST V4 APP RUNTIME');w,first,v4,app,runtime=[Path(x).resolve(strict=True) for x in sys.argv[1:]]
  run,token=stage(w,first,v4,app,runtime);print('V47_WORKSPACE='+str(run));print('V47_TOKEN_ELF='+str(token))
 except (OSError,ValueError,TypeError,KeyError,AssertionError) as e:raise SystemExit('V47 preparation stopped: '+str(e))
