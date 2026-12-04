# Integrated GPUs: a shadow and resolution cap before the 2 s TDR (OT3-1065, pass 42)

**Priority: P1** (IG1, IG4), **P2** (IG2, IG3, IG5). Performance and robustness, next to OT3-1134 (a GPU-aware
tier), OT3-1135 (a very-low tier), OT3-1127 (dynamic resolution), OT3-1074 (draws and GPU ms on the telemetry line)
and the archived `perf-low-tier-laptops.md`. Notes only, from the OT3-1499 production evidence and the code; no run.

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
