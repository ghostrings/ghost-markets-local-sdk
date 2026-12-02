from pathlib import Path
import subprocess
ROOT=Path(__file__).resolve().parents[1]
count=0
for p in sorted(ROOT.rglob('*')):
    if not p.is_file() or any(x in ('.git','dist','node_modules','.venv','__pycache__') for x in p.relative_to(ROOT).parts): continue
    if p.suffix in ('.js','.mjs'): subprocess.run(['node','--check',str(p)],check=True)
    elif p.suffix=='.py': compile(p.read_bytes(),str(p),'exec')
    elif p.suffix=='.sh': subprocess.run(['bash','-n',str(p)],check=True)
    else: continue
    count+=1
print(f'{count} JavaScript, Python and shell source syntax checks passed.')
