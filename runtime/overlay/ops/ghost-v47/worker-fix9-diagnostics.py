#!/usr/bin/env python3
"""Stage-only diagnostics for FIX9; pin both original and derived worker.
No request data, proof material or raw subprocess stderr are reported.
"""
import hashlib, os, runpy, sys
from pathlib import Path
PIN = "1a326773f471e12a0902674b22f9b9daaf6967d3b111f083dad4fcbcdcdcd7dd"
ORIGINAL = Path(__file__).resolve().parents[2] / "protocol/ghost-v4-proof-engine/worker.py"
WORKER = Path(__file__).resolve().with_name("worker-fix9.py")
DERIVED_PIN = "7e4412a715d559087057d04a1ac4ceb3ae12dde094f4f89a2e57fe011a976995"
PROVE_LINES = {113: 'private-root', 114: 'worker-lock', 118: 'salt-generation', 122: 'private-job', 125: 'witness', 126: 'witness-response', 132: 'circuit-copy', 133: 'dependency-layout', 134: 'compiled-circuit-pin', 135: 'witness-file', 136: 'xark-prove', 137: 'compiled-circuit-pin', 138: 'xark-verify', 139: 'xark-export', 140: 'compiled-circuit-pin', 141: 'export-validation', 142: 'result-assembly'}
CALL_STAGES = {"check_runtime":"runtime-inventory", "validate_record":"record-validation", "environment":"workspace-env"}

def emit(line):
    try: print(line, file=sys.stderr, flush=True)
    except OSError: pass

def stage(name):
    emit("GHOST_V47_PROVER_STAGE " + name)

def trace(frame,event,arg):
    if frame.f_code.co_filename != str(WORKER): return None
    name = frame.f_code.co_name
    if event == "call":
        if name in CALL_STAGES: stage(CALL_STAGES[name])
        if name not in ("prove", "run", "environment"): return None
    if event == "line":
        if name == "prove" and frame.f_lineno in PROVE_LINES:
            stage(PROVE_LINES[frame.f_lineno])
        elif name == "run" and frame.f_lineno == 102:
            stage("subprocess-timeout")
        elif name == "run" and frame.f_lineno == 103:
            p = frame.f_locals.get("p")
            code = getattr(p,"returncode",None)
            if type(code) is int and code != 0 and -255 <= code <= 255:
                emit("GHOST_V47_PROVER_PROCESS_STATUS code=" + str(code))
    if event == "return" and name == "environment" and type(arg) is dict:
        stage("workspace-env-valid")
    if event == "exception":
        _,exc,_ = arg
        if name == "environment" and type(exc).__name__ == "ConfigurationRefusal":
            code = getattr(exc,"code",None)
            if code in {"cargo-directory","rustup-directory","upstream-directory","toolchain-name","compiler-unavailable"}:
                emit("GHOST_V47_PROVER_CONFIG_REFUSED " + code)
        elif name == "run" and isinstance(exc,OSError):
            stage("subprocess-os-error")
        elif name == "prove" and type(exc).__name__ == "JSONDecodeError":
            stage("invalid-json-response")
        elif name == "prove" and type(exc).__name__ == "ConfigurationRefusal":
            if getattr(exc,"code",None) == "upstream-directory":
                emit("GHOST_V47_PROVER_CONFIG_REFUSED upstream-directory")
    return trace

def main():
    os.umask(0o077)
    stage("source-pin")
    if (len(sys.argv) != 2 or ORIGINAL.is_symlink() or WORKER.is_symlink()
        or hashlib.sha256(ORIGINAL.read_bytes()).hexdigest() != PIN
        or hashlib.sha256(WORKER.read_bytes()).hexdigest() != DERIVED_PIN):
        raise SystemExit(1)
    # The original worker receives exactly the same argv and private pipes.
    sys.argv[0] = str(WORKER)
    stage("request")
    sys.settrace(trace)
    try: runpy.run_path(str(WORKER), run_name="__main__")
    finally: sys.settrace(None)
    stage("worker-complete")

if __name__ == "__main__": main()
