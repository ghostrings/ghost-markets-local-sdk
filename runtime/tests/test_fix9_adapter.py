"""Exercise the real Node adapter and Python environment builder via OS pipes.

The preview response and compiler path in this test are deliberately synthetic.
No transaction, witness, proof, RPC or real wallet is used or simulated as valid.
"""
import os, json, shutil, subprocess, tempfile, unittest
from pathlib import Path
R=Path(__file__).resolve().parents[1]
class AdapterTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.p=Path(self.tmp.name)
  self.runtime=self.p/'runtime';self.runtime.mkdir(mode=0o700)
  self.cargo=self.p/'cargo';self.cargo.mkdir();self.rustup=self.p/'rustup';compiler=self.rustup/'toolchains/1.98.1-x86_64-unknown-linux-gnu/bin/rustc';compiler.parent.mkdir(parents=True);compiler.touch();compiler.chmod(0o700)
  self.up=self.p/'upstream';self.up.mkdir()
  self.ops=self.p/'ops/ghost-v47';self.ops.mkdir(parents=True)
  self.adapter=self.p/'server/src/ghost-v4-private/worker-v47-fix9.mjs';self.adapter.parent.mkdir(parents=True);shutil.copyfile(R/'overlay/server/src/ghost-v4-private/worker-v47-fix9.mjs',self.adapter)
  shutil.copyfile(R/'overlay/ops/ghost-v47/worker-fix9.py',self.ops/'worker-fix9.py')
  shared=self.p/'shared/src/ghost-v4/proof-request.mjs';shared.parent.mkdir(parents=True);shared.write_text('export function checkProofResult(){throw Error("No proof permitted in this preview-only test");}')
  # Test double at the launcher boundary. Use the actual environment builder;
  # check the dedicated env, isolated child HOME and dropped unrelated values.
  (self.ops/'worker-fix9-diagnostics.py').write_text('''import json,os,runpy,sys,tempfile
from pathlib import Path
w=runpy.run_path(str(Path(__file__).with_name('worker-fix9.py')))
r=json.load(sys.stdin);assert r=={'kind':'preview'}
assert 'SECRET_TEST' not in os.environ and 'RUSTUP_TOOLCHAIN' not in os.environ
print('GHOST_V47_PROVER_STAGE workspace-env',file=sys.stderr)
try:
    env=w['environment'](Path(sys.argv[1])/'test-home')
except w['ConfigurationRefusal'] as e:
    print('GHOST_V47_PROVER_CONFIG_REFUSED '+e.code,file=sys.stderr)
    sys.exit(1)
assert env['CARGO_HOME']==os.environ['GHOST_V47_CARGO_HOME']
assert env['RUSTUP_HOME']==os.environ['GHOST_V47_RUSTUP_HOME']
assert env['RUSTUP_TOOLCHAIN']=='1.98.1' and env['CARGO_NET_OFFLINE']=='true'
print('GHOST_V47_PROVER_STAGE workspace-env-valid',file=sys.stderr)
print('UNAPPROVED_TEST_STDERR',file=sys.stderr)
print(json.dumps({'kind':'preview'}))
''')
  (self.p/'test.mjs').write_text('''import {openLocalProofWorker} from './server/src/ghost-v4-private/worker-v47-fix9.mjs';
try {const result=await openLocalProofWorker(process.argv[2]).request({kind:'preview'});if(result.kind!=='preview')throw Error('wrong kind'); console.log('ADAPTER_PREVIEW_TEST_OK');}catch(e){console.error(e.message);process.exitCode=1;}
''')
  self.env={**os.environ,'GHOST_V47_CARGO_HOME':str(self.cargo),'GHOST_V47_RUSTUP_HOME':str(self.rustup),'GHOST_V47_RUSTUP_TOOLCHAIN':'1.98.1-x86_64-unknown-linux-gnu','GHOST_V47_UPSTREAM':str(self.up),'CARGO_HOME':'/invalid-cargo','RUSTUP_HOME':'/invalid-rustup','RUSTUP_TOOLCHAIN':'1.98.1-x86_64-unknown-linux-gnu','SECRET_TEST':'unrelated-test-value'}
 def run_adapter(self):
  return subprocess.run(['node',str(self.p/'test.mjs'),str(self.runtime)],env=self.env,text=True,capture_output=True,timeout=10)
 def test_node_to_python_dedicated_environment(self):
  p=self.run_adapter();self.assertEqual(p.returncode,0,p.stderr);self.assertEqual(p.stdout.strip(),'ADAPTER_PREVIEW_TEST_OK');self.assertIn('GHOST_V47_PROVER_STAGE workspace-env-valid',p.stderr);self.assertNotIn('UNAPPROVED_TEST_STDERR',p.stderr)
 def test_missing_dedicated_value_refuses_despite_standard_value(self):
  del self.env['GHOST_V47_RUSTUP_HOME'];self.env['RUSTUP_HOME']=str(self.rustup)
  p=self.run_adapter();self.assertNotEqual(p.returncode,0);self.assertIn('GHOST_V47_PROVER_CONFIG_REFUSED rustup-directory',p.stderr);self.assertNotIn('ADAPTER_PREVIEW_TEST_OK',p.stdout)
if __name__=='__main__':unittest.main(verbosity=2)
