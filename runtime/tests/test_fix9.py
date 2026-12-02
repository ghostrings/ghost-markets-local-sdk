import importlib.util, tempfile, pathlib, os, unittest, unittest.mock as m, json, hashlib, subprocess, sys
R=pathlib.Path(__file__).resolve().parents[1]
P=R/'overlay/ops/ghost-v47/worker-fix9.py'
spec=importlib.util.spec_from_file_location('fix9',P);w=importlib.util.module_from_spec(spec);spec.loader.exec_module(w)
class T(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.p=pathlib.Path(self.tmp.name)
  self.up=self.p/'upstream';self.cargo=self.p/'cargo';self.rustup=self.p/'rustup';self.cargo.mkdir();rustc=self.rustup/'toolchains/1.98.1-x86_64-unknown-linux-gnu/bin/rustc';rustc.parent.mkdir(parents=True);rustc.touch();rustc.chmod(0o700)
  for rel in ('zolana/sdk-libs/circuit/Cargo.toml','zolana/program-libs/interface/Cargo.toml'):
   p=self.up/rel;p.parent.mkdir(parents=True);p.touch()
  self.env={'GHOST_V47_CARGO_HOME':str(self.cargo),'GHOST_V47_RUSTUP_HOME':str(self.rustup),'GHOST_V47_RUSTUP_TOOLCHAIN':'1.98.1-x86_64-unknown-linux-gnu','GHOST_V47_UPSTREAM':str(self.up),'CARGO_HOME':'/invalid-cargo','RUSTUP_HOME':'/invalid-rustup','RUSTUP_TOOLCHAIN':'1.98.1-x86_64-unknown-linux-gnu','SECRET_TEST':'not-forwarded'}
  patch=m.patch.dict(os.environ,self.env,clear=True);patch.start();self.addCleanup(patch.stop)
 def test_environment_allowlist(self):
  e=w.environment(self.p/'private-home');self.assertEqual(e['CARGO_HOME'],str(self.cargo));self.assertEqual(e['RUSTUP_HOME'],str(self.rustup));self.assertEqual(e['RUSTUP_TOOLCHAIN'],'1.98.1');self.assertEqual(e['CARGO_NET_OFFLINE'],'true');self.assertEqual(e['RUSTUP_AUTO_INSTALL'],'0');self.assertNotIn('SECRET_TEST',e);self.assertEqual(e['HOME'],str(self.p/'private-home'))
 def test_missing_toolchain(self):
  os.environ['GHOST_V47_RUSTUP_TOOLCHAIN']='stable';self.assertRaises(w.Refusal,w.environment,self.p/'home')
 def test_relative_path_refused(self):
  os.environ['GHOST_V47_CARGO_HOME']='cargo';self.assertRaises(w.Refusal,w.environment,self.p/'home')
 def test_short_name_also_accepted(self):
  os.environ['GHOST_V47_RUSTUP_TOOLCHAIN']='1.98.1';self.assertEqual(w.environment(self.p/'home')['RUSTUP_TOOLCHAIN'],'1.98.1')
 def test_no_fallback_to_standard_variables(self):
  del os.environ['GHOST_V47_CARGO_HOME'];os.environ['CARGO_HOME']=str(self.cargo)
  with self.assertRaises(w.ConfigurationRefusal) as ctx:w.environment(self.p/'home')
  self.assertEqual(ctx.exception.code,'cargo-directory')
 def test_nonexecutable_compiler_refused(self):
  (self.rustup/'toolchains/1.98.1-x86_64-unknown-linux-gnu/bin/rustc').chmod(0o600)
  with self.assertRaises(w.ConfigurationRefusal) as ctx:w.environment(self.p/'home')
  self.assertEqual(ctx.exception.code,'compiler-unavailable')
 def test_real_python_subprocess_environment(self):
  home=self.p/'home';home.mkdir(mode=0o700)
  e=w.run([sys.executable,'-I','-c','import json,os; print(json.dumps(dict(os.environ)))'],self.p,home,5,capture=True)
  got=json.loads(e);self.assertEqual(got['HOME'],str(home));self.assertEqual(got['CARGO_HOME'],str(self.cargo));self.assertEqual(got['RUSTUP_HOME'],str(self.rustup));self.assertEqual(got['RUSTUP_TOOLCHAIN'],'1.98.1');self.assertEqual(got['CARGO_NET_OFFLINE'],'true');self.assertNotIn('SECRET_TEST',got);self.assertNotIn('GHOST_V47_CARGO_HOME',got)
 def test_diagnostics_environment_refusal_and_success(self):
  spec=importlib.util.spec_from_file_location('diag',P.with_name('worker-fix9-diagnostics.py'));d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
  from contextlib import redirect_stderr
  import io
  buf=io.StringIO();home=self.p/'home'
  with redirect_stderr(buf):
   sys.settrace(d.trace)
   try:
    w.environment(home);os.environ['GHOST_V47_RUSTUP_TOOLCHAIN']='incorrect-private-value'
    with self.assertRaises(w.ConfigurationRefusal):w.environment(home)
   finally:sys.settrace(None)
  self.assertIn('GHOST_V47_PROVER_STAGE workspace-env-valid',buf.getvalue());self.assertIn('GHOST_V47_PROVER_CONFIG_REFUSED toolchain-name',buf.getvalue());self.assertNotIn('incorrect-private-value',buf.getvalue())
 def test_diagnostics_process_exit_and_spawn_failure(self):
  spec=importlib.util.spec_from_file_location('diag',P.with_name('worker-fix9-diagnostics.py'));d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
  from contextlib import redirect_stderr
  import io
  buf=io.StringIO();home=self.p/'home';home.mkdir(mode=0o700)
  with redirect_stderr(buf):
   sys.settrace(d.trace)
   try:
    with self.assertRaises(w.Refusal):w.run([sys.executable,'-I','-c','raise SystemExit(7)'],self.p,home,5)
    with self.assertRaises(OSError):w.run([self.p/'missing-test-executable'],self.p,home,5)
   finally:sys.settrace(None)
  self.assertIn('GHOST_V47_PROVER_PROCESS_STATUS code=7',buf.getvalue());self.assertIn('GHOST_V47_PROVER_STAGE subprocess-os-error',buf.getvalue());self.assertNotIn(str(self.p),buf.getvalue())
 def test_both_layouts(self):
  for kind in w.SIZES:
   job=self.p/kind;circ=job/'circuit'/kind;circ.mkdir(parents=True);w.prepare_dependencies(job,circ);self.assertEqual((circ/'../../upstream').resolve(),self.up);self.assertTrue((job/'upstream').is_symlink())
 def test_missing_dependency(self):
  (self.up/'zolana/sdk-libs/circuit/Cargo.toml').unlink();job=self.p/'job';circ=job/'circuit/genesis';circ.mkdir(parents=True);self.assertRaises(FileNotFoundError,w.prepare_dependencies,job,circ)
 def test_digest_mutation(self):
  for kind in w.SIZES:
   c=self.p/kind;f=c/'target/xark'/f'ghost-ring-{kind}-v4-candidate'/'circuit.xbc';f.parent.mkdir(parents=True);f.write_bytes(b'compiled');cfg={'circuitDigests':{kind:w.sha(f)}};w.check_compiled(c,kind,cfg);f.write_bytes(b'changed');self.assertRaises(w.Refusal,w.check_compiled,c,kind,cfg)
 def mock_prove(self,kind,mutate=False):
  root=self.p/'runtime';root.mkdir(mode=0o700);(root/'keys').mkdir();(root/'bin').mkdir();f=root/'circuit'/kind/'target/xark'/f'ghost-ring-{kind}-v4-candidate'/'circuit.xbc';f.parent.mkdir(parents=True);f.write_bytes(b'compiled');width,size=w.SIZES[kind];(root/'keys'/f'{kind}.vk').write_bytes(b'K'*size)
  cfg={'circuitDigests':{kind:w.sha(f)}};result={'kind':kind,'witness':'{}','publicLe':'00'*(width*32),'successorRecord':'00'*600,'checkpoint':{}}
  req={'kind':kind}
  if kind=='transition':result['receipt']=[];req['checkpoint']={'salt':'old'}
  calls=[]
  def fake_run(cmd,cwd,home,timeout,input_bytes=None,capture=False):
   w.environment(home)
   if capture:calls.append('witness');return json.dumps(result).encode()
   self.assertEqual((cwd/'../../upstream').resolve(),self.up);calls.append(cmd[1]);
   if cmd[1]=='prove' and mutate:(cwd/'target/xark'/f'ghost-ring-{kind}-v4-candidate'/'circuit.xbc').write_bytes(b'changed')
  with m.patch.object(w,'check_runtime',return_value=cfg),m.patch.object(w,'validate_record'),m.patch.object(w,'run',side_effect=fake_run),m.patch.object(w,'validate_export',return_value=b'fake-test-only') as export:
   if mutate:
    self.assertRaises(w.Refusal,w.prove,root,req);self.assertEqual(calls,['witness','prove']);export.assert_not_called()
   else:
    out=w.prove(root,req);self.assertEqual(calls,['witness','prove','verify','export']);export.assert_called_once();self.assertEqual(out['kind'],kind)
   self.assertEqual(w.sha(f),cfg['circuitDigests'][kind]);self.assertEqual(list(root.glob('private-job-*')),[])
 def test_genesis_flow_mocked(self):self.mock_prove('genesis')
 def test_transition_flow_mocked(self):self.mock_prove('transition')
 def test_changed_compiled_stops_before_verify(self):self.mock_prove('genesis',True)
if __name__=='__main__':unittest.main(verbosity=2)
