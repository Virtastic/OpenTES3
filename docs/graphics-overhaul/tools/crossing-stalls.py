#!/usr/bin/env python3
"""OT3-1065: read-only analysis of the OT3-1676 per-crossing fields in the [telemetry] lines.

Usage: python3 crossing-stalls.py <data dir | log file>... [--hours N]
Reads server.log* (JSON lines, {ts, msg:'client.log', text}); never writes; prints no session,
account, IP or cell. Only windows with crossN > 0 count. Buckets per renderer + adapter class + tier:
  share of crossMs spent in NIF parse (crossNif), textures (crossTex), physics/navmesh (crossPhys),
  the rest (crossMs - nif - tex - phys); crossSfs is the StreamFS wait INSIDE those phases (a share of
  them, not a fifth slice). crossState is a plain integer: the window's delta of total ms from a joined
  cell change to that cell's WorldCellState applied (play/index.html omwCrossTelemetry, d('sms')); the
  count is not printed, so per crossing it is estimated as crossState / crossN.
  ms/crossing p50/p90 is per window (crossMs / crossN), the closest per-crossing figure 5 s deltas give.
Decision rule for OT3-1677/1678/1679: cell-crossing-hitches.md "Which of X2-X5 first".
"""
import sys, os, json, time, datetime
from collections import defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
_cs = __import__('compile-stalls')
field, num, adapter_class, files, pct = _cs.field, _cs.num, _cs.adapter_class, _cs.files, _cs.pct

PH = ('Nif', 'Tex', 'Phys', 'Sfs')

def state_ms(v):
    # plain integer ms (window delta); None when absent
    if not v or v == '-': return None
    return num(v)

def main(argv):
    hrs = None
    if '--hours' in argv:
        i = argv.index('--hours'); hrs = float(argv[i + 1]); argv = argv[:i] + argv[i + 2:]
    if not argv: sys.exit(__doc__)
    cut = time.time() - hrs * 3600 if hrs else None
    B = defaultdict(lambda: {'win': 0, 'n': 0, 'ms': 0.0, 'Nif': 0.0, 'Tex': 0.0, 'Phys': 0.0, 'Sfs': 0.0,
                             'per': [], 'stN': 0.0, 'stMs': [], 'big': 0})
    for p in files(argv):
        for line in open(p, errors='replace'):
            if 'crossN=' not in line: continue
            try:
                e = json.loads(line)
                ts = datetime.datetime.fromisoformat(e['ts'].replace('Z', '+00:00')).timestamp()
            except Exception: continue
            if cut and ts < cut: continue
            t = e.get('text', '')
            if not t.startswith('[telemetry]') or ' hidden=1' in t: continue
            n = num(field(t, 'crossN')) or 0
            if n <= 0: continue
            ms = num(field(t, 'crossMs')) or 0
            key = f"{'webgpu' if field(t, 'renderer') == 'webgpu' else 'webgl2'} {adapter_class(t)} {field(t, 'tier') or '-'}"
            b = B[key]; b['win'] += 1; b['n'] += n; b['ms'] += ms; b['per'].append(ms / n)
            for k in PH: b[k] += num(field(t, 'cross' + k)) or 0
            if (num(field(t, 'worstFrameMs')) or 0) >= 1000: b['big'] += 1
            sm = state_ms(field(t, 'crossState'))
            if sm is not None:
                b['stN'] += n; b['stMs'].append(sm / n)
    tot = defaultdict(float); allper, allst = [], []
    print("# crossing summary (windows with crossN>0, hidden skipped); shares are of crossMs; sfs is inside the phases")
    rows = sorted(B.items(), key=lambda kv: -kv[1]['n'])
    for k, b in rows:
        m = b['ms'] or 1; rest = max(0.0, b['ms'] - b['Nif'] - b['Tex'] - b['Phys'])
        print(f"{k:26s} win={b['win']} cross={b['n']:.0f} ms/cross.p50={pct(b['per'], .5):.0f} p90={pct(b['per'], .9):.0f} "
              f"nif={100*b['Nif']/m:.0f}% tex={100*b['Tex']/m:.0f}% phys={100*b['Phys']/m:.0f}% rest={100*rest/m:.0f}% "
              f"sfs={100*b['Sfs']/m:.0f}% worst>=1s={100*b['big']/b['win']:.0f}% state.p50={pct(b['stMs'], .5):.0f} p90={pct(b['stMs'], .9):.0f}")
        for x in ('n', 'ms', 'Nif', 'Tex', 'Phys', 'Sfs', 'win', 'big'): tot[x] += b[x]
        allper += b['per']; allst += b['stMs']
    if not tot['n']: print("# no crossing windows (engine before OT3-1676?)"); return
    m = tot['ms'] or 1
    s = {k: tot[k] / m for k in PH}
    print(f"# ALL win={tot['win']:.0f} cross={tot['n']:.0f} crossMs.p90={pct(allper, .9):.0f} "
          f"nif={100*s['Nif']:.0f}% tex={100*s['Tex']:.0f}% phys={100*s['Phys']:.0f}% sfs={100*s['Sfs']:.0f}% "
          f"worst>=1s={100*tot['big']/tot['win']:.0f}% state.p90={pct(allst, .9):.0f}")
    # Decision rule (cell-crossing-hitches.md): sfs >= 40% -> X2 (OT3-1677); nif+tex(CPU, sfs removed) >= 40%
    # -> X4 (OT3-1679); state.p90 >= 500 ms -> X3 (OT3-1678) in parallel (server only, no frame gain).
    cpu = max(0.0, s['Nif'] + s['Tex'] - s['Sfs'])
    pick = 'X2 OT3-1677' if s['Sfs'] >= .40 else 'X4/X5 OT3-1679' if cpu >= .40 else \
           'X2 OT3-1677' if s['Sfs'] >= cpu else 'X4/X5 OT3-1679'
    if pct(allper, .9) < 250: pick = 'none (crossMs.p90 < 250 ms)'
    print(f"# decision: first={pick}" + (" + X3 OT3-1678 (state.p90 >= 500 ms)" if pct(allst, .9) >= 500 else ''))

if __name__ == '__main__':
    main(sys.argv[1:])
