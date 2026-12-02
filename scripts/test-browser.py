"""Optional in-memory Chromium checks with installed Playwright."""
from pathlib import Path
import subprocess, sys
ROOT = Path(__file__).resolve().parents[1]
for name in ['tests/test_browser_dom.py','tests/test_extension_dom.py','scripts/preview-browser.py']:
    print(f'\n=== {name} ===', flush=True)
    subprocess.run([sys.executable, '-B', str(ROOT/name)], cwd=ROOT, timeout=90, check=True)
