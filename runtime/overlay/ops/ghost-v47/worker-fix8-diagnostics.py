#!/usr/bin/env python3
"""Stage-only diagnostics for FIX8; pin both original and derived worker.
No request data, proof material or raw subprocess stderr are reported.
"""
import hashlib, os, runpy, sys
from pathlib import Path
PIN = "1a326773f471e12a0902674b22f9b9daaf6967d3b111f083dad4fcbcdcdcd7dd"
ORIGINAL = Path(__file__).resolve().parents[2] / "protocol/ghost-v4-proof-engine/worker.py"
WORKER = Path(__file__).resolve().with_name("worker-fix8.py")
DERIVED_PIN = "a8947c3af5c458a7d75ef6c944f6a38cb53d7c83bbb81e38529b10b003b887b2"
PROVE_LINES = {100: 'private-root', 101: 'worker-lock', 105: 'salt-generation', 109: 'private-job', 112: 'witness', 113: 'witness-response', 119: 'circuit-copy', 120: 'dependency-layout', 121: 'compiled-circuit-pin', 122: 'witness-file', 123: 'xark-prove', 124: 'compiled-circuit-pin', 125: 'xark-verify', 126: 'xark-export', 127: 'compiled-circuit-pin', 128: 'export-validation', 129: 'result-assembly'}
CALL_STAGES = {"check_runtime":"runtime-inventory", "validate_record":"record-validation"}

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
        if name not in ("prove", "run"): return None
    if event == "line":
        if name == "prove" and frame.f_lineno in PROVE_LINES:
            stage(PROVE_LINES[frame.f_lineno])
        elif name == "run" and frame.f_lineno == 89:
            stage("subprocess-timeout")
        elif name == "run" and frame.f_lineno == 90:
            p = frame.f_locals.get("p")
            code = getattr(p,"returncode",None)
            if type(code) is int and code != 0 and -255 <= code <= 255:
                emit("GHOST_V47_PROVER_PROCESS_STATUS code=" + str(code))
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
