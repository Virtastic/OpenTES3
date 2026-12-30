#!/usr/bin/env python3
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
"""Which machines are slow, where, and what the time is lost to (OT3-1065). Reads the gateway's log on stdin, prints counts,
medians and sums per GPU only: no session, account, address or cell. Keeps nothing.

  ssh <host> "docker logs --since 2026-12-13T00:00:00Z <gateway> 2>&1 | grep '\"client.log\"'" | python3 -I live-slow-machines.py

A page sends its [telemetry] and its other lines under two random keys. They are joined by the draws both report for the same
seconds; an address is never read. Only visible windows count, without character creation and settling."""
import bisect, collections, datetime, json, re, sys

KV = re.compile(r'(?<![\w/])([A-Za-z][A-Za-z0-9]*)=("[^"]*"|\S*)')

def num(x):
    try: return float(x)
    except (TypeError, ValueError): return None

def pct(v, p):
    v = sorted(x for x in v if x is not None)
    return v[min(len(v) - 1, int(len(v) * p))] if v else None

def show(x, n=0): return '-' if x is None else f'{x:.{n}f}'

def place(c):
    m = re.match(r'^(-?\d+),(-?\d+)$', c)
    if not m: return 'indoors' if c not in ('?', '-', '') else '?'
    x, y = int(m[1]), int(m[2])
    if -3 <= x <= -1 and -10 <= y <= -8: return 'Seyda Neen'
    if -4 <= x <= -2 and -4 <= y <= -1: return 'Balmora'
    if 1 <= x <= 5 and -14 <= y <= -9: return 'Vivec'
    return 'other outdoors'

def gpu_name(gl):
    if re.search(r'\bApple\b.*, or similar', gl or ''): return 'Apple, which one hidden (Firefox)'  # it calls every Apple chip M1
    n = re.sub(r'^ANGLE \([\w ]+, |ANGLE Metal Renderer: |Mesa |Unspecified Version|\((?:R|TM|tm)\)', '', gl or '')
    n = re.split(r' Direct3D|, OpenGL|/PCIe|, D3D| \(powerPref|, or similar|, *\)', n)[0]
    return ' '.join(re.sub(r'\(0x0*([0-9A-Fa-f]+)\)', r'0x\1', n).split())[:44] or 'not named'

tele, page = collections.defaultdict(list), collections.defaultdict(lambda: {'gl': '', 'perf': []})
for raw in sys.stdin:
    try: e = json.loads(raw)
    except ValueError: continue
    t, sid = e.get('text'), e.get('session')
    if not isinstance(t, str) or not e.get('ts'): continue
    ts = datetime.datetime.fromisoformat(e['ts'].replace('Z', '+00:00')).timestamp()
    if t.startswith('[telemetry]'):
        d = dict(KV.findall(t.split(' div p50')[0]))
        d.update(ts=ts, calm=' chargen=1' not in t and ' settling=1' not in t)
        m = re.search(r' cell=(.*?) holder=(?:\S+) actors=(\S+)', t)
        d['cell'], d['people'] = m.groups() if m else ('?', None)
        tele[sid].append(d)
    elif t.startswith('[gl] renderer:'): page[sid]['gl'] = t[14:].strip()
    elif t.startswith('[gpu] perf'):
        d = dict(KV.findall(t))
        page[sid]['perf'].append((ts, num(d.get('draws')), num(d.get('frameMs'))))

near = collections.defaultdict(list)
for sid, p in page.items():
    for x in p['perf']: near[int(x[0] // 8)].append((x, sid))

rows = []  # (machine, renderer, tier, windows)
for w in tele.values():
    w.sort(key=lambda d: d['ts'])
    hits = collections.Counter()
    for d in w:
        dr = num(d.get('draws'))
        if dr and dr >= 50:
            hits.update({s for b in (-1, 0, 1) for x, s in near.get(int(d['ts'] // 8) + b, ())
                         if x[1] and abs(x[1] - dr) <= max(1, dr * .02) and abs(x[0] - d['ts']) < 9})
    top = hits.most_common(1)
    p = page[top[0][0]] if top and top[0][1] >= 3 else None
    perf = sorted(p['perf']) if p else []
    at, cell = [x[0] for x in perf], None
    for d in w:
        d['moved'], cell = cell is not None and cell != d['cell'], d['cell']
        d['age'] = d['ts'] - w[0]['ts']
        i = bisect.bisect(at, d['ts'])
        c = [perf[k] for k in (i - 1, i) if 0 <= k < len(perf) and abs(perf[k][0] - d['ts']) < 7]
        d['rend'] = min(c, key=lambda x: abs(x[0] - d['ts']))[2] if c else None
    v = [d for d in w if d.get('hidden') != '1' and d['calm'] and num(d.get('fps'))]
    if len(v) >= 10:
        rows.append((gpu_name(p['gl']) if p else 'WebGL 2, not joined' if v[0].get('renderer') != 'webgpu' else 'not joined', v[0].get('renderer', '-'), v[0]['tier'], v))

print('1. WHERE. gpu|renderer|tier|place|page loads|windows of 5 s|frame ms p50|p95|main thread ms p50|p95|draws|people|mpix')
group = collections.defaultdict(list)
for name, rend, tier, v in rows: group[(name, rend, tier)].append(v)
for k, vs in sorted(group.items(), key=lambda x: -sum(map(len, x[1]))):
    for pl in ('Seyda Neen', 'Balmora', 'Vivec', 'other outdoors', 'indoors'):
        z = [[d for d in v if place(d['cell']) == pl] for v in vs]
        a = [d for v in z for d in v]
        if len(a) < 10: continue
        ms, cpu = [1000 / num(d['fps']) for d in a], [num(d.get('frameMs')) for d in a]
        print(*k, pl, sum(1 for v in z if v), len(a), show(pct(ms, .5)), show(pct(ms, .95)), show(pct(cpu, .5), 1), show(pct(cpu, .95), 1),
              show(pct([num(d.get('draws')) for d in a], .5)), show(pct([num(d['people']) for d in a], .5)), show(pct([num(d.get('mpix')) for d in a], .5), 1), sep='|')

print('\n2. LOST AGAINST 30 FPS, seconds. gpu|tier|visible|lost|steady: main thread|steady: other|stops of 200 ms or more: file|cell change|new shader|rest')
for (name, rend, tier), vs in sorted(group.items(), key=lambda x: -sum(map(len, x[1]))):
    c, n = collections.Counter(), 0
    for d in (d for v in vs for d in v):
        n += 1
        fps, worst = num(d['fps']), num(d['worstFrameMs']) or 0
        lost = max(0, 5 - fps * 5 / 30)
        stop = min(lost, max(0, worst - 33) / 1000) if worst >= 200 else 0
        file = min(stop, (num(d.get('sfsStallMs')) or 0) / 1000)
        c['file'] += file
        c['cell' if d['moved'] else 'shader' if (num(d.get('pipelinesNew')) or 0) > 0 else 'rest'] += stop - file
        c['main' if (num(d.get('frameMs')) or 0) * fps >= 800 else 'other'] += lost - stop
    print(name, tier, n * 5, *[show(x) for x in (sum(c.values()), c['main'], c['other'], c['file'], c['cell'], c['shader'], c['rest'])], sep='|')

print('\n3. WORST FRAMES of 200 ms or more, seconds. gpu|tier|frames|all|file|cell change|new shader|rest|of the file waits: 1-2 reads in one place')
for (name, rend, tier), vs in sorted(group.items(), key=lambda x: -sum(map(len, x[1]))):
    c, n = collections.Counter(), 0
    for d in (d for v in vs for d in v):
        worst = num(d['worstFrameMs']) or 0
        if worst < 200: continue
        n += 1
        file = min(worst, num(d.get('sfsStallMs')) or 0)
        c['all'] += worst; c['file'] += file
        if (num(d.get('sfsMiss')) or 0) < 3 and not d['moved']: c['few'] += file
        c['cell' if d['moved'] else 'shader' if (num(d.get('pipelinesNew')) or 0) > 0 else 'rest'] += worst - file
    if n: print(name, tier, n, *[show(c[k] / 1000, 1) for k in ('all', 'file', 'cell', 'shader', 'rest', 'few')], sep='|')

print('\n4. THE MAIN THREAD, one line a page load of 10 minutes or more. gpu|tier|minutes|ms|renderer|everything else: first 10 min|10-30|30-60|later|lost to steady slowness, s')
for name, rend, tier, v in sorted(rows, key=lambda r: (r[0], -len(r[3]))):
    if len(v) < 120: continue
    rest = lambda a, b: show(pct([num(d['frameMs']) - d['rend'] for d in v if d['rend'] is not None and num(d.get('frameMs')) and a <= d['age'] < b], .5), 1)
    lost = sum(max(0, 5 - num(d['fps']) / 6) for d in v if (num(d['worstFrameMs']) or 0) < 200)
    print(name, tier, len(v) // 12, show(pct([num(d.get('frameMs')) for d in v], .5), 1), show(pct([d['rend'] for d in v], .5), 1),
          rest(0, 600), rest(600, 1800), rest(1800, 3600), rest(3600, 1e9), show(lost), sep='|')

ph = collections.defaultdict(lambda: collections.defaultdict(list))
for name, rend, tier, v in rows:
    for d in v:
        for x in (d.get('phases') or '').split(','):
            if ':' in x: ph[(name, tier)][x.split(':')[0]].append(num(x.split(':')[1]))
if ph: print('\n5. PARTS OF THE MAIN THREAD, ms p50 (phases=). gpu|tier|parts')
for k, v in ph.items(): print(*k, ' '.join(f'{a}:{show(pct(b, .5), 1)}' for a, b in sorted(v.items(), key=lambda x: -pct(x[1], .5))), sep='|')
