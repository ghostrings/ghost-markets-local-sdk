"""Verify the public package and nested runtime byte manifests."""
from pathlib import Path
import hashlib, re
ROOT = Path(__file__).resolve().parents[1]
for base in (ROOT,ROOT/'runtime'):
    count=0
    for line in (base/'SHA256SUMS').read_text().splitlines():
        digest, name = line.split('  ',1)
        path = base / name
        if not re.fullmatch('[a-f0-9]{64}',digest) or not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(base.resolve()):
            raise SystemExit(f'Invalid manifest entry: {name}')
        if hashlib.sha256(path.read_bytes()).hexdigest()!=digest:
            raise SystemExit(f'Hash mismatch: {path.relative_to(ROOT)}')
        count+=1
    print(f'{base.relative_to(ROOT)}: {count} SHA-256 entries verified')
