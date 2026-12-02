"""Run only self-contained original host checks; never start a validator."""
from pathlib import Path
import subprocess, sys
ROOT = Path(__file__).resolve().parents[1]
TESTS = [
    'tests/test_acceptance_scope.py', 'tests/test_controller_protocol.py',
    'tests/test_ember_startup_path.py', 'tests/test_extension_controller.py',
    'tests/test_sdk_lifecycle_acceptance.py', 'tests/test_sdk_lifecycle_controller.py',
    'runtime/tests/test_fix8.py', 'runtime/tests/test_fix9.py', 'runtime/tests/test_fix9_adapter.py',
]
for name in TESTS:
    print(f'\n=== {name} ===', flush=True)
    subprocess.run([sys.executable, '-I', '-B', str(ROOT/name)], cwd=ROOT, timeout=90, check=True)
print('\nAll self-contained Python host suites passed.')
