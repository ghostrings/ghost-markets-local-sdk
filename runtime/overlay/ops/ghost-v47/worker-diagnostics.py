#!/usr/bin/env python3
"""Stage-only diagnostics around the unchanged, hash-pinned local proof worker.
No request data, proof material, raw subprocess stderr, or exception messages
are reported. No environment, validation, proof or settlement changes.
"""
import hashlib, os, runpy, sys
from pathlib import Path
PIN = "1a326773f471e12a0902674b22f9b9daaf6967d3b111f083dad4fcbcdcdcd7dd"
WORKER = Path(__file__).resolve().parents[2] / "protocol/ghost-v4-proof-engine/worker.py"
PROVE_LINES = {84:"private-root",85:"worker-lock",89:"salt-generation",93:"private-job",96:"witness",97:"witness-response",103:"circuit-copy",104:"witness-file",105:"xark-prove",106:"xark-verify",107:"xark-export",108:"export-validation",109:"result-assembly"}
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
        elif name == "run" and frame.f_lineno == 73:
            stage("subprocess-timeout")
        elif name == "run" and frame.f_lineno == 74:
            p = frame.f_locals.get("p")
            code = getattr(p,"returncode",None)
            if type(code) is int and code != 0 and -255 <= code <= 255:
                emit("GHOST_V47_PROVER_PROCESS_STATUS code=" + str(code))
    return trace

def main():
    os.umask(0o077)
    stage("source-pin")
    if len(sys.argv) != 2 or WORKER.is_symlink() or hashlib.sha256(WORKER.read_bytes()).hexdigest() != PIN:
        raise SystemExit(1)
    # The original worker receives exactly the same argv and private pipes.
    sys.argv[0] = str(WORKER)
    stage("request")
    sys.settrace(trace)
    try: runpy.run_path(str(WORKER), run_name="__main__")
    finally: sys.settrace(None)
    stage("worker-complete")

if __name__ == "__main__": main()
