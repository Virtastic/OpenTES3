#!/usr/bin/env python3
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
"""Multiplayer health from the gateway log: what is breaking, for whom, and how often.

    ssh <box> 'python3 - --hours 24 --data <checkout>/data' < deploy/mp-health.py

Reads the logs the server itself writes (log.ts enableFileLog): <data>/logs/server.log for the
gateway and <data>/worlds/*/logs/server.log for each world (+ their .N rotations) -- the JSON lines
the gateway, every world and the sim peer write, plus each browser's /clientlog lines (errors and
the 5 s [telemetry]). OT3-133: it used to read /var/log/openmw-mp/openmw-mp.log, which nothing
writes on the v2 box, so it reported an empty day. --log still takes an explicit file. Prints
one plain report: the join funnel, smoothness, and every kind of failure ranked by count, so a new
problem shows up as a new line near the top instead of something to go digging for.
stdlib only: the box has python3, not node.

    ... --probe https://play.opentes3.com      (or http://localhost:8080 on the box)

OT3-293: --probe also asks the LIVE site, and reports SINGLE PLAYER and MULTIPLAYER separately,
because one deployment serves both and they fail independently: single player is the chooser at
"/" plus the engine files, served by the engine container alone; multiplayer is the gateway
(/worlds). "multiplayer DOWN, single player UP" is a gateway restart or a maintenance window,
not an outage of the site. With --probe and no logs on hand, only the probe is printed.
"""
import argparse, glob, gzip, json, os, re, time
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

ap = argparse.ArgumentParser()
ap.add_argument('--hours', type=float, default=24)
ap.add_argument('--data', default='data', help="the server's data dir (compose mounts <checkout>/data at /data)")
ap.add_argument('--log', action='append', help='a log file to read instead (repeatable); its rotations are read too')
ap.add_argument('--wait', type=float, default=30, help='with --probe: seconds to give a world that does not run yet (the gateway asks it every 5 s)')
ap.add_argument('--probe', help='base URL of the live site: report single player and multiplayer separately (OT3-293)')
ap.add_argument('--page-engine', action='store_true', help='read an index.html from stdin and print the engine it names; exit 1 if it names none or two')
args = ap.parse_args()

def page_engine(html):
    """(engine, None), or (None, why not). OT3-3671: the page's own script looks for the stamped line with a pattern that holds the
    same words, "([0-9a-f]{12})", and in January it stands ABOVE the line: the first match is not the engine. An engine is word
    characters only (a hash, or __ENGINE_VERSION__ in a page that was never stamped)."""
    found = sorted({v for v in re.findall(r'var __ENGINE_VER = "(\w*)"', html) if v})
    if len(found) == 1: return found[0], None
    return None, 'index.html names no engine (__ENGINE_VER)' if not found else f"index.html names {len(found)} engines ({', '.join(found)}): nobody can say which one players get"

if args.page_engine:
    import sys
    ver, bad = page_engine(sys.stdin.read())
    if bad: sys.exit(bad)
    print(ver); sys.exit(0)


def probe(base):
    """(single-player problems, multiplayer problems, notes): empty problem lists = up."""
    import urllib.request, urllib.error
    base = base.rstrip('/')

    def req(path, method='GET', headers=None, limit=1 << 20):
        # An explicit User-Agent: Cloudflare's bot check answers 403 to every request from the
        # default "Python-urllib/3.x", so the probe saw a DOWN site that players reached fine and
        # the release deploy rolled itself back on it (2026-11-16 18:54 UTC).
        h = {'User-Agent': 'opentes3-mp-health/1 (deploy gate)'}
        h.update(headers or {})
        r = urllib.request.Request(base + path, method=method, headers=h)
        try:
            with urllib.request.urlopen(r, timeout=15) as resp:
                return resp.status, {k.lower(): v for k, v in resp.headers.items()}, resp.read(limit) if method == 'GET' else b''
        except urllib.error.HTTPError as e:
            return e.code, {k.lower(): v for k, v in e.headers.items()}, b''
        except Exception as e:  # DNS, refused, TLS, timeout
            return 0, {}, str(e).encode()

    sp, mp, notes = [], [], []
    # Multiplayer: the gateway's public listing (what the chooser's Online card reads).
    # A directory that lists the world is not a world that runs: `up` is what its own process answered.
    down = lambda l: [str(w.get('id', '?')) for w in l['worlds'] if w.get('up') is not True] if l['worlds'] else ['none is listed']
    end = time.monotonic() + args.wait
    while True:
        code, _, body = req('/worlds')
        try:
            listing = json.loads(body) if code == 200 else None
        except ValueError:
            listing = None
        if not isinstance(listing, dict) or 'worlds' not in listing or not down(listing) or time.monotonic() >= end: break
        time.sleep(3)
    sp_on = True
    if not isinstance(listing, dict) or 'worlds' not in listing:
        mp.append(f'/worlds answered {code or body.decode(errors="replace")[:80]}, not a directory')
    else:
        notes.append(f"worlds listed: {len(listing['worlds'])}" + (', maintenance on' if listing.get('maintenance') else ''))
        if listing.get('maintenance'): mp.append('maintenance mode is on')
        if down(listing): mp.append(f"no world runs: {', '.join(down(listing))}")
        sp_on = listing.get('singlePlayer') is not False
        # OT3-278: up, but nothing simulates it -- joins are refused (retryably) until it recovers.
        for w in listing['worlds']:
            if isinstance(w, dict) and w.get('recovering'): mp.append(f"world {w.get('id', '?')} is up but unsimulated (sim peer recovering): joins are refused")
    # Single player: the chooser, the game page and the engine it names. Never through the gateway.
    code, h, body = req('/')
    page = body.decode(errors='replace')
    if code != 200: sp.append(f'/ answered {code}')
    elif 'id="chooser"' not in page or 'id="card-online"' not in page: sp.append('/ is not the chooser (no id="chooser"/"card-online")')
    elif sp_on and 'id="card-sp"' not in page: sp.append('/ has no Morrowind (single player) card')
    if not sp_on: notes.append('[setup] singlePlayer = false: the front page offers Online only')
    code, h, body = req('/index.html')
    idx = body.decode(errors='replace')
    if code != 200: sp.append(f'/index.html answered {code}')
    for k, v in (('cross-origin-opener-policy', 'same-origin'), ('cross-origin-embedder-policy', 'require-corp')):
        if h.get(k, '').lower() != v: sp.append(f'/index.html {k} is {h.get(k)!r}, the engine cannot start')
    if 'gpu-back.html' in idx:  # finding 1773: Firefox gets its picture back after a lost graphics card only by way of this page
        code, h, _ = req('/gpu-back.html', method='HEAD')
        if code != 200 or h.get('cross-origin-opener-policy', '') not in ('', 'unsafe-none'):
            notes.append(f"/gpu-back.html answered {code} with cross-origin-opener-policy {h.get('cross-origin-opener-policy')!r}: Firefox stays frozen after a lost graphics card (finding 1773)")
    ver, bad = page_engine(idx)
    d = '' if bad or ver.startswith('_') else f'e/{ver}/'
    if bad: sp.append(bad)
    else: notes.append(f"engine {ver}")
    want = {'openmw.js': 'javascript', 'openmw.wasm': 'application/wasm', 'openmw.data': 'application/octet-stream'}
    for name, ct in want.items():
        code, h, _ = req('/' + d + name, method='HEAD', headers={'Accept-Encoding': 'br'})
        if code != 200: sp.append(f'{d}{name} answered {code}')
        elif ct not in h.get('content-type', ''): sp.append(f'{d}{name} content-type {h.get("content-type")!r}')
        elif h.get('content-encoding') != 'br': notes.append(f'{d}{name} not brotli-encoded')
    # OT3-1072: the free demo is its own package (demo/<hash>/openmw-demo.{js,data}), no longer
    # inside openmw.data: ?nomw boots only if the page names it and it is served.
    m = re.search(r'var __DEMO_VER = "([^"]*)"', idx)
    if not m: sp.append('index.html names no demo package (__DEMO_VER): ?nomw cannot boot')
    else:
        dd = '' if m[1].startswith('_') else f'demo/{m[1]}/'
        for name, ct in (('openmw-demo.js', 'javascript'), ('openmw-demo.data', 'application/octet-stream')):
            code, h, _ = req('/' + dd + name, method='HEAD', headers={'Accept-Encoding': 'br'})
            if code != 200: sp.append(f'{dd}{name} answered {code}')
            elif ct not in h.get('content-type', ''): sp.append(f'{dd}{name} content-type {h.get("content-type")!r}')
    code, _, _ = req('/index.html?nomw', method='HEAD')
    if code != 200: sp.append(f'/index.html?nomw answered {code}')
    for path in ('/mwdata-manifest.json', '/mwdata/Morrowind.esm'):
        code, _, _ = req(path, method='HEAD')
        if code == 0: time.sleep(min(5, args.wait)); code, _, _ = req(path, method='HEAD')   # one answer lost on the way is no reason to send a release back
        if code == 200: sp.append(f'{path} is served to an anonymous visitor (retail data must not be public)')
        elif code == 0: sp.append(f'{path}: no answer, so nobody can say whether retail data is public')
    return sp, mp, notes


if args.probe:
    sp_bad, mp_bad, notes = probe(args.probe)
    state = lambda bad: 'DOWN' if bad else 'UP'
    print(f'== live probe {args.probe}: multiplayer {state(mp_bad)}, single player {state(sp_bad)}')
    for label, bad in (('single player', sp_bad), ('multiplayer', mp_bad)):
        print(f'{label}: {state(bad)}' + ''.join(f'\n  - {b}' for b in bad))
    if notes: print('notes: ' + '; '.join(notes))
    if not args.log and not glob.glob(os.path.join(args.data, 'logs', 'server.log*')):
        raise SystemExit(0 if not sp_bad and not mp_bad else 1)
    print()
bases = args.log or [os.path.join(args.data, 'logs', 'server.log')] + sorted(glob.glob(os.path.join(args.data, 'worlds', '*', 'logs', 'server.log')))
since = (datetime.now(timezone.utc) - timedelta(hours=args.hours)).strftime('%Y-%m-%dT%H:%M:%S')

def lines():
    paths = [p for b in bases for p in sorted(glob.glob(b + '*'), reverse=True)]
    if not paths:
        raise SystemExit(f'no logs under {bases}: pass --data <checkout>/data or --log <file>')
    for path in paths:
        op = gzip.open if path.endswith('.gz') else open
        try:
            with op(path, 'rt', errors='replace') as f:
                for raw in f:
                    if raw.startswith('{') and raw[7:26] >= since:
                        try: yield json.loads(raw)
                        except ValueError: pass
        except OSError:
            pass

ev = Counter(); warn = Counter(); sso_fail = Counter(); drops = Counter(); handoffs = Counter(); phase_shifts = Counter()
client_err = Counter(); peer_err = Counter(); accounts = set(); joined = set()
path95, path_max, snaps, first_unheld, hold_capped = [], [], 0, 0, 0
slow_reads = Counter()
slow_inside = Counter()  # archive reads: the files inside the chunk (index.html in=)
no_pose = Counter()  # windows with a drawn NPC that has no pose stream of its own (npcNoPose), by record
facing_n = facing_bad = 0  # walking NPCs drawn >120 deg off the server's heading (180s)
hitch = hitch_sfs = hidden_w = 0  # visible windows with a frame >= 500 ms; of those, >= 300 ms waiting on streamed reads
frame_by_tier = defaultdict(lambda: ([], []))  # visible play windows by tier=: (fps, frameMs) -- frameMs is engine CPU ms per frame
cross = Counter()  # OT3-1676: crossN/crossMs/... summed over the windows that had a cell crossing
hitch_pf = [0, 0]  # those windows' slow streamed reads: [named by the cell prefetch already, never named] (sfsSlowPf)
rtt50, rtt95, self_snaps, play_s = [], [], 0, 0.0
npc_worst = Counter()  # visible windows' worst-off NPC (>= 300 u): record (puppet | run locally)
seen_session = set(); lua_errors = 0; err_sessions = defaultdict(set); data_setup = {}
# OT3-258: the WebGPU opt-in. Only boots that asked for a renderer report one (index.html sends no
# renderer= field for a default WebGL2 boot), so all of this stays empty until someone opts in.
renderer_w = Counter(); renderer_adapter = Counter(); renderer_choice = Counter(); gpu_lost = 0
renderer_failed = Counter(); renderer_steps = Counter(); renderer_back = []; gpu_err = 0  # OT3-255/258: WebGPU failures while running (each reloads that tab onto WebGL2), uncaptured errors
gpu_software = Counter()  # OT3-960: WebGPU refused because the adapter was a software one (WebGL2 instead), by adapter
frame_by_renderer = defaultdict(lambda: ([], []))
num = lambda s: re.sub(r'\d[\d.:x]*', 'N', s)
f = lambda t, k: (re.search(k + r'=(\S+)', t) or [None, None])[1]

for e in lines():
    name = e.get('event', '?'); ev[name] += 1
    if e.get('level') in ('warn', 'error') and name not in ('client.log', 'simpeer.output'):
        warn[f"{e.get('level')} {name}"] += 1
    if name == 'auth.sso_ok': accounts.add(e.get('account'))
    elif name == 'auth.sso_failed': sso_fail[e.get('code', '?')] += 1
    elif name == 'player.join_world': joined.add(e.get('name'))
    elif name == 'net.rtt':  # server-measured, per player per 5 min (connection.ts flushRtt)
        rtt50.append(e.get('p50', 0)); rtt95.append(e.get('p95', 0))
    elif name == 'region.handoff': handoffs[f"{e.get('from', '?')} -> {e.get('to', '?')}"] += 1  # a player crossed a region border (server.ts simPeerPass)
    elif name == 'phase.shift': phase_shifts[f"{e.get('from') or 'base'} -> {e.get('to') or 'base'}"] += 1
    # A PLAYER's refused action only. The sim peer's own late frames after a hand-off (a burst of
    # ActorEquip / ActorDisposition when a new player takes Seyda Neen, 2026-10-21) are dropped by
    # design and read as a scripting fault here; they stay in the raw warning counts below.
    elif name in ('combat.dropped', 'actor.dropped', 'object.dropped', 'object.out_of_reach', 'state.dropped') \
            and not str(e.get('from', '')).startswith('simpeer'):
        drops[f"{name}: {e.get('why') or e.get('name', '')}" + (f" [{e['spellId']}]" if e.get('spellId') else '')] += 1
    elif name == 'simpeer.output':
        t = e.get('text', '')
        if 'Lua error' in t or "Can't start" in t or ' E]' in t:
            peer_err[num(t.split(']', 1)[-1].strip())[:140]] += 1
            if 'Lua error' in t: lua_errors += 1
    elif name == 'client.log':
        t, s = e.get('text', ''), e.get('session', '?')
        if t.startswith('[telemetry]'):
            if ' hidden=1' not in t:
                play_s += 5
                w = f(t, 'npcWorst')  # index.html: record:distance:p|l
                if w:
                    parts = w.split(':')
                    npc_worst[f"{parts[0]} ({'puppet' if parts[-1] == 'p' else 'run locally'})"] += 1
            m = re.search(r'npcPath p50=\d+ p95=(\d+) max=(\d+)', t)
            sn = f(t, 'snaps')
            if sn and sn.isdigit(): snaps += int(sn)
            # Loading and chargen are not play: the prison ship's menus ran at 1-2 fps and a world
            # settling compiles its first cell (prod 2026-10-24: most non-streaming hitches).
            settling = ' settling=1' in t or ' chargen=1' in t
            if ' hidden=1' in t: hidden_w += 1
            elif settling: pass
            else:
                wf = re.search(r'worstFrameMs=(\d+)', t); ss = re.search(r'sfsStallMs=(\d+)', t)
                fp, fm = f(t, 'fps'), f(t, 'frameMs')
                if fp and fm not in (None, '-', '0') and float(fp) > 0:  # frameMs/tier ship from 1.7.15
                    ft = frame_by_tier[f(t, 'tier') or '-']; ft[0].append(float(fp)); ft[1].append(float(fm))
                    rn = f(t, 'renderer')
                    if rn:
                        fr = frame_by_renderer[rn]; fr[0].append(float(fp)); fr[1].append(float(fm))
                for ck in ('crossN', 'crossMs', 'crossSfs', 'crossNif', 'crossTex', 'crossPhys', 'crossState'):
                    cv = re.search(r'\b' + ck + r'=(\d+)\b', t)
                    if cv: cross[ck] += int(cv[1])
                if wf and int(wf[1]) >= 500:
                    hitch += 1
                    if ss and int(ss[1]) >= 300: hitch_sfs += 1
                    pf = re.search(r'sfsSlowPf=(\d+)/(\d+)', t)
                    if pf: hitch_pf[0] += int(pf[1]); hitch_pf[1] += int(pf[2])
            rn = f(t, 'renderer')  # every window, hidden or not: how many boots run on what
            if rn:
                ge = f(t, 'gpuErr')  # cumulative per boot: count windows that have seen any (OT3-255)
                if ge and ge.isdigit() and int(ge) > 0: gpu_err += 1
                renderer_w[f"{rn} (asked by {f(t, 'rAsk') or '?'}" + (f", fell back: {f(t, 'rFallback')}" if f(t, 'rFallback') else '') + ')'] += 1
                if f(t, 'adapter'):
                    renderer_adapter[f"{rn} on {f(t, 'adapter')}" + (f" ({f(t, 'adapterDesc')})" if f(t, 'adapterDesc') else '')
                                     + (f" SOFTWARE ({f(t, 'gpuSw')})" if f(t, 'gpuSw') else '')] += 1
            mf = re.search(r'npcFacing bad=(\d+) n=(\d+)', t)
            if mf: facing_bad += int(mf[1]); facing_n += int(mf[2])
            if s not in seen_session and ' settling=1' not in t and ' chargen=1' not in t:
                seen_session.add(s)
                if f(t, 'holder') == 'none' and f(t, 'cell') not in (None, '?'): first_unheld += 1
            # A background tab runs no frames while poses keep arriving: its puppets read as off
            # their paths (363 of 1532 windows, 2026-10-16/18). Visible windows only.
            if m and ' hidden=1' not in t: path95.append(int(m[1])); path_max.append(int(m[2]))
            np = f(t, 'npcNoPose')
            if np and np.isdigit() and int(np) and ' settling=1' not in t:  # a settling world's peer may still be starting
                for rec in (f(t, 'noPoseRec') or '?').split(','): no_pose[rec] += 1
        elif t.startswith('[renderer] '):
            # OT3-960: a software adapter refused, by the page's probe (a fallback line) or by the
            # engine's own adapter (webgpu failed: software-adapter); counted by adapter.
            # The reload after an engine refusal says failed-this-tab:software-adapter: not counted twice.
            if 'software-adapter' in t and 'failed-this-tab:' not in t and not t.startswith('[renderer] engine adapter='):
                eng = re.search(r'software-adapter \(\w+: ([^\s)]+)', t)  # the engine's: (<why>: <vendor>/<arch> <description>)
                gpu_software[(f(t, 'adapter') or (eng[1] if eng else '?')) + (f" ({f(t, 'desc')})" if f(t, 'desc') else '')] += 1
            st = re.match(r'\[renderer\] (boot|step|back) to=(\S+) why=(\S+) fam=(\S+)(?: after=(\d+))?', t)
            if st:  # finding 1397: what each page started on, each step down, and why
                renderer_steps[f"{st[1]:4s} {st[2]:7s} {st[3]} ({st[4]})"] += 1
                if st[1] == 'back' and st[5]: renderer_back.append(int(st[5]))  # finding 1775: seconds from the loss to the world
            elif t.startswith('[renderer] engine adapter='):
                pass  # the engine's adapter differs from the probe's: in telemetry from then on
            elif t.startswith('[renderer] webgpu failed: '):  # a running WebGPU gave up: device-lost | gpu-errors | start-failed | start-refused | software-adapter
                if 'reloading on webgpu' not in t:  # finding 1311: the first time it starts WebGPU anew
                    renderer_failed[t[len('[renderer] webgpu failed: '):].split(' ')[0]] += 1
            else:
                renderer_choice[t[len('[renderer] '):].split(' adapter=')[0][:120]] += 1  # one per opted-in boot (OT3-255)
        elif t.startswith('[gpu] '):
            if 'device lost' in t: gpu_lost += 1  # WebGPU device losses (the page reloads; the second in a tab falls back)
        elif t.startswith('[boot] '):
            # The settle hold let the player in on its +10 s cap, the cell still unheld (index.html).
            if f(t, 'holdCapped'): hold_capped += 1
        elif 'SELF SNAP' in t:
            self_snaps += 1
        elif t.startswith('[sfs] slow read '):
            # The streamed files a player waited on, by name (index.html, 2026-10-21): what to warm next.
            slow_reads[t.split()[3].split('@')[0]] += 1
            for name in (f(t, 'in') or '').split(','):
                if name: slow_inside[name] += 1
        elif re.match(r'\[(mw|assets|data|boot)\] |\[[\d:.]+ I\] ', t):
            data_setup[s] = data_setup.get(s, 0) + 1  # info, not an error (#139 ships the boot's data setup)
        elif not t.startswith('[locker]'):
            if 'Lua error' in t: lua_errors += 1
            k = num(t)[:140]; client_err[k] += 1; err_sessions[k].add(s)

def q(a, p): return sorted(a)[min(len(a) - 1, int(p * len(a)))] if a else '-'
def top(c, n=12): return '\n'.join(f'  {v:6d}  {k}' for k, v in c.most_common(n)) or '  (none)'

print(f'== OpenTES3 multiplayer health, last {args.hours:g} h (since {since}Z)')
print(f'players signed in: {len(accounts)}   joined a world: {len(joined)}   sessions with telemetry: {len(seen_session)}')
print(f"funnel: sso ok {ev['auth.sso_ok']} | profile {ev['frontdoor.profile_set']} | new characters {ev['frontdoor.character_provisional']}"
      f" | joins {ev['player.join_world']} | friends added {ev['social.friend_added']}")
print(f"sign-ins refused:\n{top(sso_fail)}")
print(f"region handoffs (a player crossed a region border), by direction:\n{top(handoffs)}")
print(f"phase shifts (a player moved to another phase of the world), by direction:\n{top(phase_shifts)}")
print(f"let in on the settle ceiling (5 min after first frame, world not settled): {sum(v for k, v in client_err.items() if 'settle hold released' in k)}")
print(f"smoothness: NPC path p95 per 5 s window -- median {q(path95, .5)}, p90 {q(path95, .9)}, p99 {q(path95, .99)}, max {q(path_max, 1)} u"
      f" ({len(path95)} windows) | snaps {snaps} | sessions whose first window was unheld {first_unheld}"
      f" | let in unheld on the hold's cap {hold_capped}")
print(f"network: round trip (server-measured) median p50 {q(rtt50, .5)} ms, p95 of p95s {q(rtt95, .95)} ms ({len(rtt50)} samples)"
      f" | own body pulled back (SELF SNAP) {self_snaps} = {self_snaps / max(play_s / 3600, 1e-9):.1f}/h over {play_s / 3600:.1f} h played")
print(f"NPCs drawn 300 u+ off their server path, worst per visible 5 s window:\n{top(npc_worst, 8)}")
print(f"NPCs drawn with no pose stream of their own (5 s windows, by record):\n{top(no_pose, 6)}")
if cross['crossN']:  # OT3-1676: what one crossing costs on average, and where it goes (sfs is a share of the others)
    cn = cross['crossN']
    print(f"cell crossings: {cn}, mean {cross['crossMs'] / cn:.0f} ms (StreamFS wait {cross['crossSfs'] / cn:.0f}, NIF {cross['crossNif'] / cn:.0f},"
          f" textures {cross['crossTex'] / cn:.0f}, physics/navmesh {cross['crossPhys'] / cn:.0f}); server cell state total {cross['crossState']} ms")
print(f"hitches: {hitch} visible windows with a frame of 500 ms or more, {hitch_sfs} of them waiting 300 ms+ on streamed game files"
      f" (their slow reads: {hitch_pf[0]} already named by the cell prefetch, {hitch_pf[1]} never named) | {hidden_w} windows in a background tab (not counted)")
print('frame time by tier (visible play windows; frameMs high = CPU-bound, low with low fps = GPU-bound):\n' + ('\n'.join(
    f"  {k:5s} fps p50 {q(v[0], .5)} p10 {q(v[0], .1)} | frameMs p50 {q(v[1], .5)} p90 {q(v[1], .9)} ({len(v[0])} windows)"
    for k, v in sorted(frame_by_tier.items())) or '  (no frameMs yet)'))
if renderer_steps:
    print(f"renderer: page starts (boot) and steps down while running (step), where to, why and in which browser (finding 1397):\n{top(renderer_steps, 20)}")
    gone = sum(v for k, v in renderer_steps.items() if re.match(r'step (webgpu|webgl2) ', k))
    if gone: print(f"graphics card lost or given up: {gone} reloads, {len(renderer_back)} back in the world, after {q(renderer_back, .5)} s (median), {q(renderer_back, 1)} s (longest)")
if renderer_w or renderer_choice or gpu_lost or renderer_failed or gpu_software:
    print(f"renderer opt-in (WebGPU rollout, OT3-258): boots by choice:\n{top(renderer_choice, 8)}")
    print(f"...telemetry windows by renderer:\n{top(renderer_w, 8)}\n...by adapter:\n{top(renderer_adapter, 8)}\n...WebGPU device losses: {gpu_lost}")
    print(f"...WebGPU given up while running (tab reloaded onto WebGL2):\n{top(renderer_failed, 8)}\n...windows of a client whose graphics had errors (WebGPU errors, or draws WebGL2 refused): {gpu_err}")
    print(f"...WebGPU refused on a software adapter (would have drawn on the CPU; WebGL2 instead): {sum(gpu_software.values())}\n{top(gpu_software, 8)}")
    print('...frame time by renderer (visible play windows):\n' + ('\n'.join(
        f"  {k:6s} fps p50 {q(v[0], .5)} p10 {q(v[0], .1)} | frameMs p50 {q(v[1], .5)} p90 {q(v[1], .9)} ({len(v[0])} windows)"
        for k, v in sorted(frame_by_renderer.items())) or '  (none yet)'))
print(f"facing: walking NPCs drawn turned round (>120 deg off the server) {facing_bad}/{facing_n} samples" + (f" ({100 * facing_bad / facing_n:.1f}%)" if facing_n else ''))
print(f'Lua errors (peer + clients): {lua_errors}')
print(f"sim outages (OT3-278): disabled {ev['simpeer.disabled']}, recovered {ev['simpeer.recovered']}, failed recovery attempts {ev['simpeer.recovery_failed']}, "
      f"joins refused (logged, rate-limited) {ev['sim.join_refused']}, players evicted after the grace {ev['sim.outage_evict']}, world exits {ev['sim.outage_exit']}, "
      f"operator alerts {ev['sim.outage_alert']} (recovered after one {ev['sim.outage_recovered']}), slow-peer restarts {ev['simpeer.restart_slow']}")
print(f"sim peer start failures: {ev['simpeer.start_timeout']}   peer errors:\n{top(peer_err, 8)}")
print(f"refused player actions (a thing a player did that did nothing):\n{top(drops)}")
print(f"streamed files the game waited on (>300 ms), by file:\n{top(slow_reads)}")
print(f"...inside the archives (what the prefetch should name):\n{top(slow_inside)}")
# Ranked by how many SESSIONS hit it: one tab left open logged 2,986 copies of one error.
print('browser errors, by sessions that hit them [lines]:')
print('\n'.join(f'  {len(v):4d} sessions [{client_err[k]:5d}]  {k}'
                for k, v in sorted(err_sessions.items(), key=lambda kv: -len(kv[1]))[:12]) or '  (none)')
print(f"server warnings/errors by event:\n{top(warn)}")
