"""Exercise the actual lifecycle shell's startup guards, not a mock controller command.
No validator, proof, keys, or network activity is involved.
"""
import importlib.util
import os
from pathlib import Path
import subprocess
import tempfile
from unittest.mock import patch

KIT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('ember_controller', KIT / 'ember-local/controller.py')
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
runner = KIT / 'runtime/run-sdk-owned-lifecycle.sh'
# Execute the actual, unchanged shell statements through the gate ownership check.
# Stop before tool discovery, preparation, compilation or ledger startup.
source = runner.read_text()
boundary = '\nexport PATH='
assert source.count(boundary) == 1
prelude = source.split(boundary, 1)[0] + '\nprintf "GATE_PREFLIGHT_OK\\n"\n'
assert 'stat -c' in prelude and 'GHOST_V48_BROWSER_GATE' in prelude

with tempfile.TemporaryDirectory() as t:
    home = Path(t).resolve()
    root = home / 'ghost-dev-gates'
    root.mkdir(mode=0o700)
    paths = [home / 'ghost-amm-atomic-cpi.test', root / 'first-buy.test/ghost-v4-local-first-buy', root / 'custom-ring-settlement.test/ghost-custom-ring-settlement-candidate', root / 'native-v45.test/privacycash-ghost-v45-native-composition', home / 'ghost-v4-private-prover-test']
    for p in paths:
        p.mkdir(parents=True, mode=0o700)

    def check(gate, accepted):
        env = {**os.environ, 'HOME': str(home), 'GHOST_V48_BROWSER_GATE': str(gate), 'GHOST_V48_EXTENSION_PAYER': 'A'*44}
        p = subprocess.run(['bash','-c',prelude,str(runner),*map(str,paths)],env=env,capture_output=True,text=True,timeout=10)
        assert (p.returncode == 0) == accepted, (p.returncode,p.stdout,p.stderr)
        assert ('GATE_PREFLIGHT_OK' in p.stdout) == accepted

    old = root / 'ghost-v48-ember.repro/gate'
    old.mkdir(parents=True, mode=0o700)
    check(old, False)
    print('PASS reproduced previous Ember startup path refusal')

    with patch.object(c.Path, 'home', return_value=home):
        directory = c.new_evidence_directory()
    run = c.EmberRun(directory, paths, build_report={})
    assert directory.name.startswith('ghost-v48-browser.ember-')
    assert directory.stat().st_mode & 0o777 == 0o700
    check(run.gate, True)
    print('PASS actual Ember allocator accepted by unchanged lifecycle shell')

    run.gate.chmod(0o755)
    check(run.gate, False)
    run.gate.chmod(0o700)
    print('PASS permissive gate rejected by unchanged ownership/mode check')

    legacy = root / 'ghost-v48-browser.previous/gate'
    legacy.mkdir(parents=True, mode=0o700)
    check(legacy, True)
    print('PASS existing browser namespace remains compatible')

print('GHOST_V48_EMBER_STARTUP_PATH_TESTS 4/4 PASS')
