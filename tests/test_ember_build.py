"""Original pinned template derivation and fail-closed build checks."""
import importlib.util,json,shutil,sys,tempfile,hashlib,os
from pathlib import Path
from html.parser import HTMLParser
KIT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('ember_builder',KIT/'ember-local/build.py');b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)
WEB=Path(sys.argv[1]).resolve(strict=True)
class Scan(HTMLParser):
 def __init__(self):super().__init__();self.ids={};self.scripts=[];self.forms=[];self.tags=[]
 def handle_starttag(self,t,attrs):
  a=dict(attrs);self.tags.append((t,a))
  if 'id' in a:assert a['id'] not in self.ids;self.ids[a['id']]=(t,a)
  if t=='script':self.scripts.append(a.get('src'))
  if t=='form':self.forms.append(a)
with tempfile.TemporaryDirectory() as temp:
 os.umask(0o077);root=Path(temp);dest=root/'pages';report=b.build(WEB,dest);html=(dest/'index.html').read_text();p=Scan();p.feed(html)
 assert len(p.forms)==2 and [x['id'] for x in p.forms]==['launch-form','trade-form'];assert 'hidden' in p.forms[1]
 for n in ('launch-button','trade-button'):assert p.ids[n][0]=='button' and p.ids[n][1]['type']=='submit' and 'disabled' in p.ids[n][1]
 for n in ('name','symbol','amount'):assert 'readonly' in p.ids[n][1]
 assert p.ids['amount'][1]['value']=='0.1';assert p.scripts==['wallet.js','routes.js','entry.js']
 assert all(not any(k.startswith('on') or k=='style' for k in a) for _,a in p.tags)
 assert all(not a.get('href','').startswith(('/','http:','https:')) and not a.get('src','').startswith(('/','http:','https:')) for _,a in p.tags)
 assert len(report['originalInputs'])==8 and report['production']=='BLOCKED' and report['originalApplicationModified'] is False
 assert report==json.loads((dest/'build.json').read_text())
 assert all(hashlib.sha256((dest/n).read_bytes()).hexdigest()==h for n,h in report['generatedFiles'].items())
 print('PASS original form IDs, submit controls, read-only settings, script isolation and build hashes')
 try:b.build(WEB,dest);raise AssertionError('Overwritten prior page build')
 except FileExistsError:pass
 print('PASS no overwrite of existing generated build')
 altered=root/'web';altered.mkdir()
 for n in b.PINS:
  q=altered/n;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(WEB/n,q)
 (altered/'create.html').write_bytes((altered/'create.html').read_bytes()+b'\n')
 try:b.build(altered,root/'changed');raise AssertionError('Changed original accepted')
 except ValueError:pass
 assert not (root/'changed').exists()
 print('PASS altered template fails closed before output')
 (altered/'create.html').unlink();(altered/'create.html').symlink_to(WEB/'create.html')
 try:b.build(altered,root/'linked');raise AssertionError('Symlink source accepted')
 except ValueError:pass
 assert not (root/'linked').exists()
 print('PASS symlinked template rejected')
print('GHOST_V48_EMBER_BUILD_TESTS 4/4 PASS')
