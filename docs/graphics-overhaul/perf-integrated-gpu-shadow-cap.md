# Integrated GPUs: a shadow and resolution cap before the 2 s TDR (OT3-1065, pass 42)

> **Rebuild (pass 328): must be carried over, step 2.** The new shadow maps need the same limits for integrated graphics; nothing in the new design sets them by itself.

> **What a limited laptop looks like as a whole, who gets it, and two leftovers of this cap (pass 359): [`what-most-laptops-get.md`](what-most-laptops-get.md).**

**Priority: P1** (IG1, IG4), **P2** (IG2, IG3, IG5). Performance and robustness, next to OT3-1134 (a GPU-aware
tier), OT3-1135 (a very-low tier), OT3-1127 (dynamic resolution), OT3-1074 (draws and GPU ms on the telemetry line)
and the archived `perf-low-tier-laptops.md`. Notes only, from the OT3-1499 production evidence and the code; no run.

> **23 December 2026 (pass 348):** in the release as IG1. 12,288 as approved on 2026-12-10 because of OT3-1499; question to the maintainer open (OT3-3170): back to 16,384 with the smaller shadows kept. For and against, and three more hangs since: [`release-look.md`](release-look.md), section 6.

## What happened (OT3-1499, prod 2026-12-03 00:20 UTC)

- Adapter `intel/gen-12lp` (Intel UHD, Tiger Lake, 32 EU or fewer), WebGPU chosen by policy, **1920x1080**, tier
  **high**: a 4096x4096 shadow array with 2 cascades (2 x 4096^2 x 4 B = 128 MiB, the logged 134 MB).
- First 26 frames: `frameMs` 164 mean, **max 2038 ms**. 3 s later `DXGI_ERROR_DEVICE_HUNG`: Windows' TDR resets a
  GPU that runs one workload for about 2 s.
- The page fell back to WebGL2 and the session rejoined in about 12 s. Commit `712d070bf` now remembers the failure
  for 14 days (`opentes3.gpuFailed`), so the same browser does not hang again. That stops the repeat; it does not
  stop the **first** hang, and it does not help the same machine on WebGL2, which renders the same shadow load.

## Why the tier gave an iGPU "high"

`play/index.html` (the `__tier` line before `var TIER`, about line 3233): the tier comes from
`navigator.deviceMemory >= 8`, or, when it is absent, `hardwareConcurrency >= 8`. **The GPU is never asked.** Any
8 GB laptop is "high": `shadowRes 4096`, `shadowMaps 2`, `shadowDist 4096`, `vd 16384`, `minSize 0.005`. The
page already knows the GPU before the settings are written: the WebGPU probe's `adapterInfo` (vendor,
architecture, line ~1917) and WebGL's `UNMASKED_RENDERER_WEBGL` (line ~1674). The budget note (bake order B)
already said "today's tier puts an Intel UHD 630 on high"; this is the first live crash that follows from it.

Also relevant: `wgpu_scene.cpp` records the whole frame, shadow cascades included, into **one submit**. On a slow
GPU the TDR is judged on that one workload, so the first frames (pipeline creation, every texture uploaded, both
cascades of a fresh 16384-unit view) are the most likely to cross 2 s, which is what the log shows.

## Proposals

- **IG1 (P1): an integrated-GPU cap inside the tier.** Classify the adapter once, before `TIER` is read:
  integrated if WebGPU `adapterInfo.vendor` is `intel` (any architecture except the Arc `xe-hpg`/`xe-lpg+` dGPUs),
  or the WebGL renderer string matches `Intel(R) (U)?HD|Iris|Intel\(R\) Graphics` without `Arc`, or `AMD Radeon(TM)
  Graphics`/`Vega \d+` APUs, or Apple `M\d` is left alone (Apple is fine at this load). On an integrated adapter:
  `shadowRes` at most **2048** (2 cascades stay: 32 MiB instead of 128, a quarter of the shadow fill), `vd` at most
  12288 (the mid value). `?tier=` and a saved setting still win. This is the cheap
  half of OT3-1134 and can ship before the rest of it. Cost: about 20 lines in `index.html`, a unit test in
  `renderer-select.test.ts` style; engine image rebake, no C++.
- **IG2 (P2): render scale 0.75 by default on integrated adapters at 1080p and above** (`window.__renderW` is
  already scaled at line ~2299; the post chain's AA pass softens the upscale). Look call: the maintainer judges the
  stills. Fill cost falls about 44%.
- **IG3 (P2): a first-frames watchdog.** If any of the first 60 frames exceeds 700 ms (well under the 2 s TDR) on a
  policy-chosen high tier, lower `shadow map resolution` to 2048 at runtime (OpenMW rebuilds the shadow textures on
  a settings change) and log `[gfx] shadow cap: slow start`. Needs the setting to be live-changeable on both
  renderers; check `wg_shadows.cpp` first. Engine C++, engine rebake.
- **IG4 (P1): put the adapter class on the telemetry line** (`gpu=igpu|dgpu|apple|sw` next to `tier=`), so live data
  says how many players are on integrated GPUs and what their `frameMs`/`gpuMs` are per tier. Without it IG1's
  thresholds are guesses. Folds into OT3-1074/OT3-1134.
- **IG5 (P2): split the first submits.** Submit the shadow pass separately from the main pass (two
  `queue.submit`s per frame) for the first N frames, or always on integrated adapters, so no single workload holds
  the GPU for the whole frame. The cost is one extra submit (tens of microseconds). WebGPU only.

## Measurement plan (before IG1's numbers are final)

1. **Arc A750 harness, s989/s990** at 1920x1080, `?tier=high` against `?tier=high&shadowres=2048` and
   `&shadowres=2048&shadowmaps=1`, both renderers: the shadow pass's share of `gpuMs` (OT3-1074's field). The Arc is
   about 8-10x an UHD 620, so scale its numbers as a lower bound, not a prediction.
2. **Live data, read-only:** after IG4 ships, a week of `[telemetry]` lines grouped by `gpu=` and `tier=`; the
   `[renderer] adapter=` boot line already carries the architecture today, so a first count is possible now from
   the prod log (how many `intel/gen-9`, `gen-11`, `gen-12lp` sessions boot, and on which tier).
3. **One real iGPU:** a Tiger Lake or Kaby Lake laptop with Chrome on Windows (the maintainer's or a tester's),
   `?renderer=webgpu&tier=high` at 1080p, then with the cap: does the first-frame maximum stay under 700 ms, does
   it hang. This is the only check that reproduces the TDR; the harness cannot.
4. Budget check (`perf-budget.md`): IG1 and IG2 are cost-saving, so they are allowed on every tier; IG3 and IG5 are
   free when they do not fire.

## Risk

- Browser: renderer strings are sometimes masked (Firefox `resistFingerprinting`, Safari); unknown keeps today's
  behaviour. Misclassifying a dGPU as integrated only costs it some shadow sharpness.
- MP: none; shadows are local. A shorter `vd` does not change what the server streams.

## Rebake and assets

IG1, IG2, IG4: page only (engine image rebuild). IG3, IG5: engine C++ (engine rebake; the peer is headless and has no
shadows). No assets, no licensing concern.

## Implementation spec (pass 53, OT3-1499): IG1 + IG4

Code read at `9df2b86a9`, all in `play/index.html`:
**Re-checked at `8e6edefa0` (pass 95): `play/index.html` moved about +120 lines; use these.** `__devMem` :3354,
`__cores` :3362, `__tier` :3363, `TIER` table :3371-3375 (insert the cap after :3375), `__omwTier` :3382 (add
`gpu` here), `[tier]` line :3388, shadow settings :3520-3521, `omwGl` :1745, `omwSoftwareAdapter(info, adapter)`
:1912 (**now two arguments**: pass the adapter through or call with `(info, null)`), `omwAdapterName` :1973,
`window.__omwRenderer = dec` :2150, `omwRendererTelemetry` :2003, `[telemetry]` line :1269-1272 (now also carries
OT3-1547's `usedMb`), `[mem]` line :986. Server: `server/src/net/http.ts` parses telemetry field by field
(`TIER_RE` :498, `USED_RE` :476), so unknown keys pass; add a `GPU_RE` the same way to file by class.
**What OT3-1499 already shipped (not IG1):** `omwGpuFailRemembered`/`omwGpuFailSticky` (:1955-1972) remember a
device hang or pipeline failure in `localStorage opentes3.gpuFailed` for 14 days and keep policy boots on WebGL2
(`rFallback=failed-this-browser:...`). That moves the hung iGPU off WebGPU but **does not cap shadows or vd**, so
IG1 is still needed: the cap applies on both renderers. Two consequences: (a) on a `failed-this-browser` boot the
probe is skipped, `__omwRenderer.adapterInfo` is null, and `omwGpuClass` must fall back to `omwGl.renderer` (the
spec's second input already covers it; add that fixture); (b) `omwRendererTelemetry` returns '' on a default
boot, so IG4's `gpu=` must be appended on the `[telemetry]` line itself, not inside that function. The
`powerPreference = 'high-performance'` hint (:672-683) means a dual-GPU laptop should report its dGPU; an `igpu`
class on such a machine is a signal worth logging, not a bug in the classifier.
- Tier: `__devMem`/`__cores` (~3226-3234), `__tier` (:3235), the `TIER` table (:3243-3247), `__omwTier` (:3254),
  the `[tier]` log line (:3260). Shadows: `shadow map resolution` / `number of shadow maps` (:3389-3390, `?shadowres`
  and `?shadowmaps` override); view distance `__vd` (`?vd=` override).
- GPU facts already known by then: `omwGl = omwGlCheck(...)` (:1681, `omwGl.renderer` = `UNMASKED_RENDERER_WEBGL`,
  `omwGl.software`), the WebGPU decision `window.__omwRenderer` (set at :2062, `.adapterInfo` = vendor,
  architecture, description), `omwSoftwareAdapter` (:1824), `omwAdapterName` (:1885).
- Telemetry: the `[telemetry]` line (:1206-1207, already carries `tier=`).

**The change.**
1. A pure function next to `omwSoftwareAdapter`, marked `/*GPUCLASS*/ ... /*END GPUCLASS*/` so the test can
   extract it like `/*GLCHECK*/`:
   `function omwGpuClass(info, glRenderer)` returns `'sw' | 'igpu' | 'dgpu' | 'apple' | ''` (unknown):
   - `sw` when `omwSoftwareAdapter(info)` or the GL string matches the software list;
   - `apple` when vendor `apple` or the GL string matches `/Apple M\d/`;
   - `igpu` when vendor `intel` and architecture not `xe-hpg` (Arc), or the GL string matches
     `/Intel\(R\) (U?HD|Iris|Graphics)/` without `Arc`, or `/AMD Radeon\(TM\) Graphics|Radeon Vega \d+ Graphics/`;
   - `dgpu` when vendor `nvidia`, or `amd` not matched above, or Intel Arc;
   - `''` otherwise (masked strings: today's behaviour).
   Input: `(window.__omwRenderer && window.__omwRenderer.adapterInfo) || null` and `omwGl ? omwGl.renderer : ''`.
2. After `var TIER = {...}[__tier];` (:3247): `var __gpuClass = omwGpuClass(...)`; if `__gpuClass === 'igpu'` and
   no `?tier=` in the URL, `TIER = Object.assign({}, TIER, { shadowRes: String(Math.min(+TIER.shadowRes, 2048)),
   vd: String(Math.min(+TIER.vd, 12288)) })`. `?shadowres=`, `?vd=` and a saved Options value still win (they are
   read after, unchanged). Log it on the `[tier]` line: `gpu=igpu cap=shadow2048,vd12288`. Store
   `window.__omwTier.gpu = __gpuClass`.
3. IG4: append `' gpu=' + ((window.__omwTier && window.__omwTier.gpu) || '-')` to the `[telemetry]` line (:1207),
   and to the `[mem]` line (:923). Server side, check that the telemetry parser (`grep -rn "tier=" server/src`)
   keeps unknown keys; add `gpu` to its known fields if it whitelists.
4. Rollback switch: `?igpucap=0` skips step 2 (the class is still logged).

**Parity check.** dGPU and unknown: the settings text written to `settings.cfg` is byte-identical to today's
(test it). `server/test/renderer-select.test.ts`-style test (`server/test/gpu-class.test.ts`) extracting the
`GPUCLASS` block: fixtures for `intel/gen-12lp`, `gen-9`, `xe-hpg` (Arc A750 = dgpu: the harness must stay
uncapped), `ANGLE (Intel, Intel(R) UHD Graphics 620 ...)`, `ANGLE (Intel, Mesa Intel(R) Arc(tm) A750 ...)`,
`AMD Radeon(TM) Graphics`, `NVIDIA GeForce RTX 3060`, `Apple M2`, SwiftShader, empty. A second test asserts
the generated settings for each class and `?tier=high` / `?igpucap=0` / `?shadowres=4096` overrides.

**Measurement.** Harness: s989/s990 at 1920x1080 `?tier=high` vs `?tier=high&shadowres=2048&vd=12288` (forces
what the cap writes), both renderers: shadow share of `gpuMs`, frame p50/p95 (expected: lower, within budget).
Live, read-only: count `[renderer] adapter=intel/gen-*` boots per tier in the prod log now; after release, a week
of `[telemetry] gpu=igpu` lines: first-26-frame `frameMs` max must stay under 700 ms, and no repeat of
`DXGI_ERROR_DEVICE_HUNG` on gen-12lp. The real TDR check needs one Tiger Lake/Kaby Lake laptop (the harness
cannot reproduce it).

**Risks.** A dGPU misread as integrated loses some shadow sharpness only; masked strings keep today's tier. The
Arc harness must classify `dgpu` or every s989 baseline shifts: the fixture covers it. Effort half a day. Page only
(engine image rebuild, no C++).

## Exact diff (pass 110): IG1 + IG4 in rank2-all.diff

In `~/opentes3-work/gfx-diffs-combined/rank2-all.diff` (with FX1), at `016075b9b`. `omwGpuClass` and
`omwTierGpuCap` live in the RENDERER block (testable like the renderer functions), the WebGL renderer string is kept
as `window.__omwGlRenderer` (the probe is skipped on WebGL2 and `failed-this-browser` boots), the cap is applied right
after the TIER table, before `__vd` and the shadow settings. `[tier] ... gpu=igpu cap=shadow2048,vd12288`;
` gpu=` on `[telemetry]` (after `tier=`) and `[mem]` (after `growFailed=`, keeps clientmemory's anchored regex);
server `observeClientGpuClass` -> `opentes3_client_frame_ms_by_gpu{gpu,tier}`. Spec correction: Dawn names the Arc
A750 `gen-12hp` (harness logs), so `gen-12hp`/`xe-hpg`/`xe-2hpg` are dGPU; `xe-lpg` (Meteor Lake) is integrated.
Test `server/test/gpu-class.test.ts` (19 adapter fixtures, cap/override cases, boot ordering, server metric) fails
on HEAD. Checks: see the README section.

## Pass 249 refresh (2026-12-09, head `bb4c4fb2c`)

- `rank2-all.diff` (sha `6627337eabc9`, IG1+IG4 OT3-1499, FX1 OT3-1500) still applies clean on HEAD alone and on
  top of `rank1-all.diff`; no r2 needed. Nothing since 2026-12-04 touched its files' hunks (play/index.html, metrics.ts,
  http.ts, wgsl-bake.mjs).
- Scratch apply on a `git archive` copy: `node --check wgsl-bake.mjs` ok, `gpu-class.test.ts` 4 pass 0 fail; reverted
  (copy deleted). No C++ in the diff, so syn.sh does not apply.
- The pass-174 AMD gap (780M classed dgpu) is already fixed in the diff (pass 175: APU name regex + PCI ids, fixture
  pins 780M as igpu).
- Cost/benefit unchanged: page + server only, no engine rebake needed for IG1/IG4 (FX1 acts at WGSL bake time), off
  with `?igpucap=0` / `OMW_WGSL_FXC_CHECK=warn`; still the only guard against OT3-1499's first-session TDR. No new
  live evidence read (no ssh this pass). Still waiting on the maintainer (APPROVE-PATCHES); not applied.
