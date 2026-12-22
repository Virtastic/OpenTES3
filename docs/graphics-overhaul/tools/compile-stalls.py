#!/usr/bin/env python3
"""OT3-1065: read-only analysis of compile/link stalls in the [telemetry] lines (after hotfix 11).

Usage: python3 compile-stalls.py <data dir | log file>... [--hours N]
Reads server.log* (JSON lines, {ts, msg:'client.log', text}); never writes; prints no session,
account, IP or cell. Buckets per renderer + adapter class:
  WebGPU: pipelinesNew / pipelineMs.  WebGL2: programsNew / linkMs / linkMaxMs.
A window "stalls" when worstFrameMs >= STALL_MS; it is "compile-coincident" when the same window
created pipelines/linked programs, and "compile-explained" when that compile time covers >= half
of the worst frame (linkMaxMs on WebGL2, pipelineMs on WebGPU).
"""
import sys, os, glob, json, re, time, datetime
from collections import defaultdict, Counter

STALL_MS = 250.0

def field(t, k):
    m = re.search(r'(?:^| )' + k + r'=(\S+)', t)
    return m.group(1) if m else None

def num(v):
    try: return float(v) if v not in (None, '-') else None
    except ValueError: return None

def adapter_class(t):
    a = (field(t, 'adapter') or field(t, 'gpu') or '').lower()
    if not a or a == '-': return 'unknown'
    for k, c in (('nvidia', 'nvidia'), ('geforce', 'nvidia'), ('intel', 'intel'), ('amd', 'amd'),
                 ('radeon', 'amd'), ('apple', 'apple'), ('qualcomm', 'mobile'), ('adreno', 'mobile'),
                 ('mali', 'mobile'), ('arm', 'mobile'), ('swiftshader', 'software'), ('llvmpipe', 'software')):
        if k in a: return c
    return 'other'

def files(args):
    for p in args:
        if os.path.isdir(p):
            for q in glob.glob(p + '/logs/server.log*') + glob.glob(p + '/worlds/*/logs/server.log*'):
                if not q.endswith('.gz'): yield q
        else: yield p

def pct(xs, q):
    if not xs: return 0.0
    xs = sorted(xs); return xs[min(len(xs) - 1, int(q * len(xs)))]

def main(argv):
    hrs = None
    if '--hours' in argv:
        i = argv.index('--hours'); hrs = float(argv[i + 1]); argv = argv[:i] + argv[i + 2:]
    if not argv: sys.exit(__doc__)
    cut = time.time() - hrs * 3600 if hrs else None
    B = defaultdict(lambda: {'c': Counter(), 'n': [], 'ms': [], 'max': []})
    for p in files(argv):
        for line in open(p, errors='replace'):
            if '[telemetry]' not in line: continue
            try:
                e = json.loads(line)
                ts = datetime.datetime.fromisoformat(e['ts'].replace('Z', '+00:00')).timestamp()
            except Exception: continue
            if cut and ts < cut: continue
            t = e.get('text', '')
            if not t.startswith('[telemetry]') or ' hidden=1' in t: continue
            gpu = field(t, 'renderer') == 'webgpu'
            b = B[('webgpu' if gpu else 'webgl2') + ' ' + adapter_class(t)]
            c = b['c']; c['windows'] += 1
            if gpu: n, ms, mx = num(field(t, 'pipelinesNew')), num(field(t, 'pipelineMs')), num(field(t, 'pipelineMs'))
            else: n, ms, mx = num(field(t, 'programsNew')), num(field(t, 'linkMs')), num(field(t, 'linkMaxMs'))
            if gpu and n is None: c['oldEngine'] += 1
            n = n or 0
            if n > 0:
                c['compileWin'] += 1; b['n'].append(n); b['ms'].append(ms or 0); b['max'].append(mx or 0)
            w = num(field(t, 'worstFrameMs')) or 0
            if w >= STALL_MS:
                c['stall'] += 1
                if n > 0:
                    c['stall+compile'] += 1
                    if (mx or 0) >= 0.5 * w: c['stall:compileExplained'] += 1
                elif (num(field(t, 'sfsStallMs')) or 0) >= 0.6 * w: c['stall:streaming'] += 1
                else: c['stall:other'] += 1
    rows = sorted(B.items(), key=lambda kv: -kv[1]['c']['windows'])
    out = []
    for k, b in rows:
        c = b['c']
        out.append(f"{k:18s} win={c['windows']} compileWin={c['compileWin']} stall={c['stall']} "
                   f"stall+compile={c['stall+compile']} explained={c['stall:compileExplained']} "
                   f"streaming={c['stall:streaming']} other={c['stall:other']} "
                   f"n.p50={pct(b['n'],.5):.0f} ms.p50={pct(b['ms'],.5):.1f} ms.p95={pct(b['ms'],.95):.1f} "
                   f"max.p95={pct(b['max'],.95):.1f}" + (f" oldEngine={c['oldEngine']}" if c['oldEngine'] else ''))
    T = Counter(); [T.update(b['c']) for b in B.values()]
    st = T['stall'] or 1
    head = [f"# compile-stall summary (STALL_MS={STALL_MS:.0f}, hidden windows skipped)",
            f"# windows={T['windows']} compileWin={T['compileWin']} stalls={T['stall']} "
            f"with-compile={T['stall+compile']} ({100*T['stall+compile']/st:.0f}%) "
            f"compile-explained={T['stall:compileExplained']} ({100*T['stall:compileExplained']/st:.0f}%) "
            f"streaming={T['stall:streaming']} other={T['stall:other']}"]
    for l in (head + out)[:10]: print(l)

if __name__ == '__main__':
    main(sys.argv[1:])
