# Live client telemetry, 2026-12-04: what the fields mean and what the stalls are

OT3-1065 note (pass 174). Notes only. Read from `play/index.html` at `3c5857109` and the ready diffs in
`~/opentes3-work/gfx-diffs-combined/`. The trigger: the coordinator saw live WebGPU clients with `fps=0.2-6.5`,
`worstFrameMs` from 2.6 s to 45 s, and one device-lost fallback to WebGL2. The adapters were Apple Metal,
AMD RDNA3 and Intel Xe-LPG. This note gives no verdict on those players. It says how to read the lines and
how to split them into buckets.

## Where the line comes from

`omwTelemetry()` (index.html ~1061-1310) posts one `[telemetry]` line every 5 s to `/clientlog`. The gateway
writes it as a `client.log` JSON event (`text`, `session`) into `<data>/logs/server.log` and
`<data>/worlds/*/logs/server.log`. `deploy/mp-health.py` already reads those files.

- **It is sent only while `netstate === 'Joined'`** (line 1233). Before the join, the window's counters are
  thrown away. The boot loading screen therefore never shows up. A cell change or a teleport after the
  join does show up, and so does chargen (`chargen=1`) and a world settling (`settling=1`).
- Counters reset after every send (line 1305), so each line covers about 5 s. `secs` is the real time since
  the last send, and a stalled main thread makes it longer than 5 s.

## The fields

| field | source | meaning |
|---|---|---|
| `fps` | rAF callbacks in the window divided by `secs` | **Displayed** frames per second (requestAnimationFrame ticks). 0.2 means one rAF in 5 s. |
| `worstFrameMs` | the largest gap between two rAF callbacks in the window | The **longest time the main thread or compositor gave no frame**. The gap restarts on `visibilitychange`, so time spent away from the tab is not counted. One synchronous block of N ms on the main thread gives worstFrameMs ≥ N. |
| `pumps` | `window.__fps`: engine frames counted in `pumpFrame` and updated once per ≥1 s | **Engine** frames per second. It is updated only when a pump **finishes** after 1 s. During one long pump it keeps its old value (stale, not 0). It is set to 0 only at runtime init. |
| `frameMs` | `window.__frameMs`: the mean wall time of `pumpFrame` (a→b) over that second | **CPU ms per engine frame**: simulation, culling, and the GL or WebGPU command encoding/submit. It does **not** include GPU execution, except where the driver blocks inside a call (sync readbacks, `mapAsync` waits, a pipeline compile inside `createRenderPipeline`). |
| `tier` | `__omwTier.tier` | The settings tier the page booted with (low/mid/high). |
| `heapMb` | `wasmMemory.buffer.byteLength` | The **reserved** wasm heap. It only grows. |
| `usedMb`/`peakUsedMb` | the allocator in use (OT3-1547) | **Wrong until OT3-1819** (pass 321): the counter only drifts down and wraps below zero. After it: the allocator's high-water mark, which never falls within a page load. |
| `jsMb` | `performance.memory.usedJSHeapSize` | The JS heap, Chromium only (`-` on Safari and Firefox). |
| `draws`, `progs`, `texb`, `gpuMs`, `gpuMaxMs` | `omwGlPerfTelemetry` | Per frame. On **WebGPU only `draws` is reported, and `gpuMs=-`**: there is no GPU timer on WebGPU. So a WebGPU line cannot show GPU time directly. |
| `atlas=1 atlasMeshes/Merged/Mb/PeakMb/Ms/Refused`, `atlasWhy` | `omwAtlasTelemetry` (OT3-1069) | The texture atlas: meshes packed, its live and peak memory, **atlasMs = build time** (that work runs on the main thread). `atlasWhy` lists the top reasons for refusal while nothing is packed. |
| `actorDraws`, `actorShadowDraws`, `actorsDrawn` | OT3-1108 | The actors' share of the draws. |
| `renderer`, `rAsk`, `adapter`, `adapterDesc`, `gpuSw` | `omwRendererTelemetry` | Present **only when the renderer was not the default** (`r.source !== 'default'`). A plain WebGL2 boot sends no adapter, so a per-adapter split covers opted-in or WebGPU sessions only. |
| `rFallback=<reason>` | `r.fellBack` | This load runs WebGL2 because WebGPU failed: a probe failure, a device loss or an error-limit trip. It stays set for the whole session. |
| `gpuLost=<n>` | sessionStorage `opentes3.gpuLost` | The number of WebGPU device losses **in this tab's session**, kept across reloads. ≥1 together with `rFallback` is the "lost, then reloaded onto WebGL2" path (index.html ~2126-2290). |
| `gpuErr=<n>` | uncaptured WebGPU errors | 30 errors in 10 s gives up on WebGPU (`OMW_GPU_ERROR_LIMIT`). |
| `hidden=1` | `document.hidden` or a visibility change during the window | **The tab was in the background.** rAF stops, so `fps≈0` and a huge `worstFrameMs` are expected there. The engine keeps pumping over MessageChannel, so `pumps` stays above 0. **Leave these windows out.** `mp-health.py` already does. |
| `sfsMiss`, `sfsStallMs`, `sfsSlow`, `sfsSlowTop` | StreamFS | Game-file reads that went to the network, and how long the main thread **waited** for them. |
| `settling=1`, `chargen=1` | MP state | A world that is still settling (its first cell compile) or chargen menus. These are not normal play. |

## Telling the cases apart

| pattern (visible windows only) | most likely cause |
|---|---|
| `hidden=1`, any fps or worstFrameMs | Background tab. Not a stall. |
| `worstFrameMs` ≥ 1000, `sfsStallMs` close to worstFrameMs | **Streaming stall**: the main thread waited on the network for a game file (prefetch gap; see `sfsSlowTop`). |
| `worstFrameMs` ≥ 1000, `settling=1` or a `cell=` change from the previous line, `sfsStallMs` small | **Cell load**: a synchronous NIF/texture build and the atlas (`atlasMs` jumps). On WebGPU, also first-use pipeline creation. A one-off per cell. |
| `worstFrameMs` 2-45 s, **one window**, `pumps` unchanged from the previous line, then normal | A single long pump. On WebGPU, the main candidate is **pipeline/shader compile on first use** (Dawn and Metal compile synchronously from the page's point of view), or a device hang that recovers. 45 s is longer than any streaming read the logs have shown, which points at the driver. |
| `fps` < 5 **sustained**, `frameMs` high (≥ 50) | **CPU-bound**: the engine itself is slow (sim, culling, encoding). Rank 1 is aimed at this. |
| `fps` < 5 sustained, `frameMs` low (≤ 15), `pumps` ≈ fps | **GPU-bound**: the engine hands off a frame quickly and then waits on the GPU or compositor. On WebGPU `gpuMs=-`, so this rule is the only evidence. |
| `pumps` much greater than `fps`, not hidden | The engine runs but the compositor shows few frames. That points at present/swap-chain back-pressure, a GPU that is behind. |
| `gpuLost≥1`, `rFallback=` on later lines | The device was lost: a TDR/watchdog or an out-of-memory. Lines before the loss with a huge `worstFrameMs` are the hang that caused it. |

**Caveat on `pumps` during a stall:** `__fps` only changes when a pump completes, so the line sent right after a
45 s pump can still carry the second before it. Compare it with the next line, not that one.

## The three adapter classes, and which ready patch helps

The ready patches are on the INDEX ranked list: rank 1 is `rank1-all.diff`, the CPU savings; rank 2 is
`rank2-all.diff`, the iGPU cap plus the `gpu=` class field.

| adapter | rank 2's `omwGpuClass` | rank 2 cap applies? | expected help |
|---|---|---|---|
| **Intel Xe-LPG** (Meteor/Arrow Lake iGPU, WebGPU vendor `intel`, arch `xe-lpg`) | `igpu` (fixture row present) | **Yes**: shadows ≤ 2048, vd ≤ 12288 | Rank 2 is the first fix: OT3-1499's device hang was exactly an Intel iGPU at high-tier shadows. Rank 1 (WebGPU side 4.5-6.9 ms/frame CPU) helps second, since these are low-power CPUs too. |
| **Apple Metal** (M-series, vendor `apple`) | `apple` | **No**: it keeps today's tier | Mostly rank 1. If the lines are GPU-bound (low frameMs) on base M1/M2, the cap does **not** reach them. Either an `apple` → cap rule (needs a look call, M3+/Pro are fine at high) or the first-frames watchdog in rank 2's scope. A multi-second single window on Apple is most likely Metal pipeline compile: the WGSL module cache or prewarm work (renderer notes) is the lever, not the cap. |
| **AMD RDNA3** | WebGPU vendor `amd` → **`dgpu`**, whatever the part | **Pass 175: yes.** Before pass 175: no, even for the 780M/760M iGPU (Phoenix/Hawk Point report `amd` / `rdna-3`) | **Fixed in rank 2 (pass 175):** `amd` + description matching `AMD Radeon(TM) [NNNM ]Graphics`/`Vega N`, or a known APU PCI id (0x15bf 780M, 0x15c8 760M, 0x1681 680M, 0x1638, ...) → `igpu`; anything else `amd` stays `dgpu`. The gap was: the WebGL branch catches `AMD Radeon(TM) Graphics` as igpu, but the WebGPU branch returns `dgpu` for every `amd`. The fix is a small one: on WebGPU, `amd` plus `adapterDesc` matching `/Radeon(\(TM\))? (Graphics|7[0-9]0M)/` → `igpu` (or use `info.description`). A discrete RX 7000 would be CPU-bound or a pipeline stall (rank 1, prewarm), not a GPU limit. |

Neither patch fixes a **single 45 s window**. That is compile or hang behaviour. The rank 2 watchdog (first frames)
and a pipeline prewarm during the loading screen are what address it, plus a `gpuStallMs`-style counter: measure
the time spent inside `createRenderPipeline`/`createShaderModule` per window, so the next round of data names it.
That counter is new; file it as a follow-up to OT3-1074 rather than guessing.

## Ops query (read-only, no personal data)

`mp-health.py` already prints "telemetry windows by adapter" and frame time by renderer. The query below adds what it
lacks: per adapter, a split of **visible** windows into streaming, cell/settling, single long stall, sustained GPU-bound
and sustained CPU-bound. It reads only the `[telemetry]` text, keyed by the adapter token. No session id, account,
IP or cell name is printed. Python stdlib, run on the box against the data dir, with no writes:

```
ssh <box> 'sudo -n python3 - /opt/opentes3-mp/data 24' <<'PY'
import sys, glob, json, re, time, datetime
from collections import Counter, defaultdict
d, hrs = sys.argv[1], float(sys.argv[2]); cut = time.time() - hrs * 3600
f = lambda t, k: (re.search(r'(?:^| )' + k + r'=(\S+)', t) or [None, None])[1]
num = lambda v: float(v) if v and re.fullmatch(r'[\d.]+', v) else None
B = defaultdict(Counter)
for p in glob.glob(d + '/logs/server.log*') + glob.glob(d + '/worlds/*/logs/server.log*'):
    if p.endswith('.gz'): continue
    for line in open(p, errors='replace'):
        if '[telemetry]' not in line: continue
        try: e = json.loads(line)
        except Exception: continue
        try: ts = datetime.datetime.fromisoformat(e['ts'].replace('Z', '+00:00')).timestamp()
        except Exception: continue
        if ts < cut: continue
        t = e.get('text', '')
        if not t.startswith('[telemetry]'): continue
        a = (f(t, 'renderer') or 'webgl2-default') + ' ' + (f(t, 'adapter') or '-')
        b = B[a]; b['windows'] += 1
        if ' hidden=1' in t: b['hidden'] += 1; continue
        fps, w, fm, st = num(f(t, 'fps')), num(f(t, 'worstFrameMs')), num(f(t, 'frameMs')), num(f(t, 'sfsStallMs')) or 0
        if f(t, 'rFallback'): b['fallback'] += 1
        if (num(f(t, 'gpuLost')) or 0) > 0: b['gpuLost>0'] += 1
        if ' settling=1' in t or ' chargen=1' in t: b['settling/chargen'] += 1; continue
        if w and w >= 1000 and st >= 0.6 * w: b['stall:streaming'] += 1
        elif w and w >= 1000: b['stall:other>=1s'] += 1
        elif fps is not None and fps < 10 and fm is not None and fm >= 40: b['slow:cpu'] += 1
        elif fps is not None and fps < 10: b['slow:gpu?'] += 1
        else: b['ok'] += 1
for a, b in sorted(B.items(), key=lambda kv: -kv[1]['windows']):
    print(f"{a:40s} " + ' '.join(f"{k}={v}" for k, v in b.most_common()))
PY
```

Notes on the query:
- The timestamp is the `ts` key, an ISO-8601 UTC string (`new Date().toISOString()` in `log()`,
  `server/src/log.ts` ~220); the line itself is `client.log` with `{ ip, session, text }` (`server/src/net/http.ts`
  ~593), so the query reads only `text`. Pass 174 guessed `time`/`t` (neither exists), so every line passed the hours
  filter; pass 175 parses `ts`, and a line without one is skipped.
- `.gz` rotations are skipped, to keep it cheap.
- `webgl2-default -` collects every default WebGL2 session, which carries no adapter (see the table above). Rank 2's
  `gpu=` field (IG4) is what would split those.
- `stall:other>=1s` together with `renderer=webgpu` is the bucket to watch for the compile/hang theory. If it is
  per-session one-off (first lines after join, or after a cell change), it is compile. If it repeats every window, the
  device is hanging.

## What to do with it

1. Run the query on the live box. Coordinator only, with the maintainer's ok for ssh as usual. It is read-only.
2. If Intel/AMD iGPU sessions dominate `slow:gpu?`: ship rank 2, after amending it with the AMD-on-WebGPU `igpu` rule
   above.
3. If `slow:cpu` dominates on any class: rank 1.
4. If `stall:other>=1s` on WebGPU dominates: WebGPU pipeline prewarm plus a compile-time counter (new ticket under
   OT3-1074 / OT3-1065). A stricter WebGPU→WebGL2 rule for those adapters is the stop-gap; that is the maintainer's
   call.

Cost: none for the query. The AMD rule is a 1-2 line page change to `rank2-all.diff` (no rebake of C++, it rides a page
deploy). Risk: misclassifying a discrete AMD part as igpu caps its shadows at 2048, which is a visible but harmless
change.

## Compile/link stalls after hotfix 11 (pass 186)

Hotfix 11 carries both counters: WebGPU `pipelinesNew=`/`pipelineMs=` (OT3-1074 follow-up) and WebGL2
`programsNew=`/`linkMs=`/`linkMaxMs=` (OT3-1649, fc382d15f; printed only when non-zero). The read-only script
`docs/graphics-overhaul/tools/compile-stalls.py` (stdlib, no writes, prints no session/account/IP/cell) buckets them
per renderer + adapter class (nvidia, amd, intel, apple, mobile, software, other, unknown = default WebGL2 with no
adapter) and splits windows with `worstFrameMs >= 250` into: with a compile in the same window, compile-explained
(`linkMaxMs` or `pipelineMs` >= half the worst frame), streaming (`sfsStallMs` >= 60%), and other. It prints at most
10 lines: two summary lines, then one row per class with p50/p95 of the counts and ms. `oldEngine=` counts WebGPU
windows with no `pipelinesNew` field (pre-hotfix clients).

Coordinator only, after hotfix 11 ships, with the usual ok for ssh:

```
ssh <box> 'sudo -n python3 - /opt/opentes3-mp/data --hours 24' < docs/graphics-overhaul/tools/compile-stalls.py
```

Tested only on a synthetic 400-line log (scratch, not committed). Reading it: a high compile-explained share on a
class means a pipeline prewarm (WebGPU) or the COMPLETION_STATUS parallel link (`webgl2-program-link-stalls.md`) is
the fix; a high `other` share means the stalls are not compile and the hang/streaming notes apply.
