#!/usr/bin/env python3
"""Private seeded-local proof worker. No RPC, wallet keys, network or signing.
The real Xark CLI verifies every generated proof before export. The on-chain
strict verifier remains authoritative. Never expose this as a public HTTP API.
"""
import contextlib, fcntl, hashlib, json, os, re, secrets, shutil, signal, stat, subprocess, sys, tempfile
from pathlib import Path
MAX = 512 * 1024
MOD = 21888242871839275222246405745257275088548364400416034343698204186575808495617
XARK_SHA = '601877774fddc659c403e90fdce3c9d95e793bda41576d64a5df2e8c559751e5'
SIZES = {'genesis':(34,2688), 'transition':(52,3840)}
class Refusal(ValueError): pass
class ConfigurationRefusal(Refusal):
    """Fixed local configuration status; no paths or private values."""
    def __init__(self,code):self.code=code;super().__init__('local workspace configuration refused')
def need(condition, reason):
    if not condition: raise Refusal(reason)
def sha(path):
    with Path(path).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
def pairs(items):
    out={}
    for key,value in items:
        need(key not in out,'duplicate JSON field');out[key]=value
    return out
def loads(raw):
    return json.loads(raw, object_pairs_hook=pairs, parse_constant=lambda _: (_ for _ in ()).throw(Refusal('nonfinite JSON')))
def exact(obj,keys):need(type(obj) is dict and set(obj)==set(keys),'request fields differ')
def hx(s,n):
    need(type(s) is str and len(s)==2*n and re.fullmatch('[a-f0-9]+',s) is not None,'noncanonical bytes')
    return bytes.fromhex(s)
def field_salt():return (secrets.randbelow(MOD-1)+1).to_bytes(32,'big').hex()
def private_root(path):
    p=Path(path).absolute();need(not p.is_symlink(),'runtime symlink');p=p.resolve(strict=True);s=p.stat()
    need(stat.S_ISDIR(s.st_mode) and s.st_uid==os.getuid() and s.st_mode&0o077==0,'runtime must be owned and private');return p
def private_file(p):
    s=p.lstat();need(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and s.st_mode&0o077==0 and s.st_nlink==1,'runtime file not private')
def inventory(root):
    files={}
    for top in ('bin','circuit','keys'):
        for p in (root/top).rglob('*'):
            need(not p.is_symlink(),'symlink in runtime');
            if p.is_file():private_file(p);files[p.relative_to(root).as_posix()]=sha(p)
            elif p.is_dir():need(p.stat().st_uid==os.getuid() and p.stat().st_mode&0o077==0,'runtime directory not private')
    return files
def check_runtime(root):
    m=root/'runtime.json';private_file(m);cfg=loads(m.read_bytes());exact(cfg,('scope','files','circuitDigests','nativePins'))
    need(cfg['scope']=='SEEDED_LOCAL_TEST_ONLY' and cfg['files']==inventory(root),'runtime inventory mismatch')
    need(cfg['files'].get('bin/xark')==XARK_SHA,'Xark binary differs')
    need('bin/ghost_v4_application_witness' in cfg['files'],'witness executable absent')
    exact(cfg['circuitDigests'],SIZES)
    for kind,(_,size) in SIZES.items():
        need((root/'keys'/f'{kind}.vk').stat().st_size==size,'key width differs')
        expected=f'circuit/{kind}/target/xark/ghost-ring-{kind}-v4-candidate/circuit.xbc'
        need(cfg['files'].get(expected)==cfg['circuitDigests'][kind],'compiled circuit mismatch')
    return cfg
def validate_record(root,req):
    allowed={
      'genesis':('kind','market_record','base','membership'),
      'preview':('kind','market_record','checkpoint','trader','action'),
      'transition':('kind','market_record','checkpoint','trader','action','selected','plan')}
    need(type(req) is dict and req.get('kind') in allowed,'unsupported request')
    exact(req,allowed[req['kind']]);raw=hx(req['market_record'],600)
    need(raw[16:48]==b'\xd6'*32 and raw[48:80]==b'\x4b'*32,'only the retained synthetic local coordinator')
    for kind,offset in [('genesis',208),('transition',240)]:need(raw[offset:offset+32].hex()==sha(root/'keys'/f'{kind}.vk'),'market verification key mismatch')
    need(raw[8]==4 and raw[12:14]==(10000).to_bytes(2,'little'),'profile or lock differs')
    return raw
def configured_directory(name):
    value=os.environ.get(name,'');p=Path(value)
    code={'GHOST_V47_CARGO_HOME':'cargo-directory','GHOST_V47_RUSTUP_HOME':'rustup-directory','GHOST_V47_UPSTREAM':'upstream-directory'}[name]
    if not value or not p.is_absolute():raise ConfigurationRefusal(code)
    try:
        p=p.resolve(strict=True)
        if not p.is_dir():raise ConfigurationRefusal(code)
    except (OSError,RuntimeError):raise ConfigurationRefusal(code) from None
    return p
def prepare_dependencies(job,circuit):
    upstream=configured_directory('GHOST_V47_UPSTREAM')
    (job/'upstream').symlink_to(upstream,target_is_directory=True)
    for rel in ('zolana/sdk-libs/circuit/Cargo.toml','zolana/program-libs/interface/Cargo.toml'):
        manifest=(upstream/rel).resolve(strict=True)
        need(manifest.is_file() and (circuit/'../../upstream'/rel).resolve(strict=True)==manifest,'circuit dependency layout differs')
def check_compiled(circuit,kind,cfg):
    compiled=circuit/'target/xark'/f'ghost-ring-{kind}-v4-candidate'/'circuit.xbc'
    need(compiled.is_file() and not compiled.is_symlink() and sha(compiled)==cfg['circuitDigests'][kind],'compiled circuit differs from runtime pin')
def environment(home):
    # No inherited application credentials or RPC URLs. Existing compiler tools
    # are available on PATH if required by the pinned Xark CLI.
    # Dedicated runner-owned settings survive Cargo/nextest normalization of
    # standard RUSTUP_TOOLCHAIN. Neither caller JSON nor arbitrary inherited
    # environment may select a compiler or dependency checkout.
    cargo=configured_directory('GHOST_V47_CARGO_HOME');rustup=configured_directory('GHOST_V47_RUSTUP_HOME')
    if os.environ.get('GHOST_V47_RUSTUP_TOOLCHAIN') not in ('1.98.1','1.98.1-x86_64-unknown-linux-gnu'):
        raise ConfigurationRefusal('toolchain-name')
    compiler=rustup/'toolchains'/'1.98.1-x86_64-unknown-linux-gnu'/'bin'/'rustc'
    if not compiler.is_file() or not os.access(compiler,os.X_OK):raise ConfigurationRefusal('compiler-unavailable')
    return {'HOME':str(home),'PATH':os.environ.get('PATH','/usr/bin:/bin'),'LANG':'C.UTF-8','LC_ALL':'C','CARGO_NET_OFFLINE':'true','TERM':'dumb','RUST_BACKTRACE':'0','RUST_MIN_STACK':'16777216','CARGO_HOME':str(cargo),'RUSTUP_HOME':str(rustup),'RUSTUP_TOOLCHAIN':'1.98.1','RUSTUP_AUTO_INSTALL':'0','RUSTUP_NO_UPDATE_CHECK':'1'}
def run(cmd,cwd,home,timeout,input_bytes=None,capture=False):
    p=subprocess.Popen([str(x) for x in cmd],cwd=cwd,env=environment(home),stdin=subprocess.PIPE if input_bytes is not None else subprocess.DEVNULL,stdout=subprocess.PIPE if capture else subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
    try:out,_=p.communicate(input_bytes,timeout=timeout)
    except subprocess.TimeoutExpired:
        with contextlib.suppress(ProcessLookupError):os.killpg(p.pid,signal.SIGKILL)
        p.communicate();raise Refusal('local proof operation timed out')
    need(p.returncode==0,'local proof operation failed')
    if capture:need(len(out)<=MAX*4,'local result too large');return out
def validate_export(export,kind,public,key):
    width,size=SIZES[kind];need(len(public)==width*32 and len(key)==size,'proof ABI width differs')
    need(all(int.from_bytes(public[i:i+32],'little')<MOD for i in range(0,len(public),32)),'noncanonical public field')
    out=Path(export);proof=(out/'instruction_data.bin').read_bytes();lib=(out/'src/lib.rs').read_text()
    need((out/'verifying_key.solana.bin').read_bytes()==key and (out/'public_inputs.solana.bin').read_bytes()==public and len(proof)==256+len(public) and proof[256:]==public and any(proof[:256]),'proof export key, statement or encoding differs')
    need(f'pub const NUM_PUBLIC_INPUTS: usize = {width};' in lib and 'pub const SETUP: &str = "seeded";' in lib,'proof setup or field width differs')
    return proof
def prove(root,req):
    root=private_root(root);lock=root/'worker.lock'
    fd=os.open(lock,os.O_WRONLY|os.O_CREAT|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,'wb') as f:
        private_file(lock);fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        cfg=check_runtime(root);validate_record(root,req);kind=req['kind'];request=dict(req)
        if kind=='genesis':request['salt']=field_salt()
        if kind=='transition':
            request['new_salt']=field_salt();request['transition_salt']=field_salt()
            while request['new_salt']==req['checkpoint']['salt']:request['new_salt']=field_salt()
        with tempfile.TemporaryDirectory(prefix='private-job-',dir=root) as tmp:
            job=Path(tmp);home=job/'home';home.mkdir(mode=0o700)
            xark=root/'bin/xark';helper=root/'bin/ghost_v4_application_witness'
            result=loads(run([helper],job,home,120,json.dumps(request,separators=(',',':')).encode(),True))
            need(type(result) is dict and result.get('kind')==kind,'witness response differs')
            if kind=='preview':exact(result,('kind','state','receipt','inputs','outputs'));return result
            need(set(result)==({'kind','witness','publicLe','successorRecord','checkpoint'}|({'receipt'} if kind=='transition' else set())),'witness result shape')
            public=hx(result['publicLe'],SIZES[kind][0]*32);hx(result['successorRecord'],600)
            witness=result.pop('witness');need(type(witness) is str and 0<len(witness.encode())<=MAX,'witness encoding')
            loads(witness)  # Actual Xark declared-json output; no caller-supplied path or command.
            circuit=job/'circuit'/kind;circuit.parent.mkdir(mode=0o700);shutil.copytree(root/'circuit'/kind,circuit,symlinks=False)
            prepare_dependencies(job,circuit)
            check_compiled(circuit,kind,cfg)
            inp=job/'inputs.json';inp.write_text(witness,encoding='utf-8');inp.chmod(0o600)
            run([xark,'prove','--inputs',inp],circuit,home,1200)
            check_compiled(circuit,kind,cfg)
            run([xark,'verify'],circuit,home,300)
            export=job/'export';run([xark,'export','--out',export,'--crate-name','ghost-local-application-proof'],circuit,home,120)
            check_compiled(circuit,kind,cfg)
            proof=validate_export(export,kind,public,(root/'keys'/f'{kind}.vk').read_bytes())
            result.update(proofHex=proof.hex(),setup='SEEDED_LOCAL_TEST_ONLY',verification='XARK_CLI_VERIFIED_BEFORE_EXPORT',proofSha256=hashlib.sha256(proof).hexdigest())
            return result
if __name__=='__main__':
    os.umask(0o077)
    try:
        need(len(sys.argv)==2 and not sys.stdout.isatty(),'use private process pipes, not terminal output');raw=sys.stdin.buffer.read(MAX+1);need(len(raw)<=MAX,'request too large');req=loads(raw);out=prove(sys.argv[1],req);sys.stdout.write(json.dumps(out,separators=(',',':'))+'\n')
    except (OSError,ValueError,TypeError,KeyError,IndexError,subprocess.SubprocessError):
        print('GHOST local proof request refused; no proof or private diagnostic emitted.',file=sys.stderr);sys.exit(1)
