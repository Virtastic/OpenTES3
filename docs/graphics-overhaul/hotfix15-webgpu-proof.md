# Hotfix 15 WebGPU proof plan (OT3-1065 pass 308)

> **Pass 321 (2026-12-22): three changes before the run.** (1) s1711 is fixed on `ot3-fan-hf15scen` (`3f244df60`). (2) s1712 as
> written cannot pass: OT3-1799 clamps every canvas to 5.5 MP, so none is 9144 wide. It is replaced: section 3 and
> `~/opentes3-work/gfx-diffs-combined/hf15-s1712-r2.diff`. (3) **Land `hf15-canvas-one-owner.diff` before the bake**
> ([`canvas-size-one-owner.md`](canvas-size-one-owner.md)): without it OT3-1799 leaves the engine drawing 36 MP behind a
> clamped canvas, s1712 leg A fails, and WebGL2 on a 4K screen at 100% shows a cropped picture (from code, not seen).

Notes only. What the next bake + harness run must show before the hotfix 15 WebGPU fixes (OT3-1787..1794) go from
Awaiting Bake/Sweep to Merged. Head at writing: `090884916` (OpenTES3). All runs: `HARNESS_LANES=1`,
`HARNESS_RETRY=0`, `HARNESS_GPU=intel` (Arc A750, ANGLE gl-egl), engine baked with `OMW_WEBGPU=1 TEST_HOOKS=1`,
`HARNESS_RENDERER=webgpu` unless a row says `both`, idle machine (no bake beside it). A FLAKY pass is not evidence.

## 0. Gate thresholds (from `webgpu-readiness-audit.md` section 7)

Every WebGPU scenario below, for the whole run, per client log:
- **0** `[gpu] wgsl miss`, **0** `texture skipped`, `missingTextures=0`, `skipped=0` (glDefault/unused allowed);
- `omw_wgpu_pipelines_after_warmup` (after `omw_wgpu_mark_warm`) **<= 12**, no single frame over **250 ms** of `pipelineMs`;
- the new `[telemetry]` fields (OT3-1793): `missModules=0 missTextures=0 missUniforms=0 skippedDraws=0 asyncFail=0
  texSkipped=0` in every 5 s window after the first scene frame (`pendingPipelines`/`keptDraws` may be non-zero in
  the first window only);
- no client falls back (`gpu-modes.mjs rendererVerdict`), except where the scenario allows it (s1613, s1711).

Live half (after ship, 24 h, >= 200 WebGPU sessions per family): wgMiss*/wgSkip = 0 in >= 99% of windows
(server metric `opentes3_client_render_health_windows_total` by renderer/kind, OT3-1793); worstFrameMs p95 WebGPU
<= WebGL2; no window with `pipelineMs` > 2000; `rFallback` + `failed-this-tab` < 2% of boots; `gpuLost` < 0.5%;
frameMs p50 WebGPU <= 1.05x WebGL2. Breaking any one rolls that family back to WebGL2 by config.

## 1. Fix by fix

| ticket | fix (commit) | proving scenario | must show |
|---|---|---|---|
| OT3-1787 | `[gpu] wgsl miss` on objects/terrain/groundcover -> `omwWebGpuFail('wgsl-miss')` -> reload on WebGL2 (`76699fe80`, page only) | **none fires it on a full bake** (no miss is the goal). New **s1711** (below). Negative proof: every scenario in section 2 logs no `[renderer] webgpu failed: wgsl-miss` | s1711: reloaded page decided `webgl2`, `fellBack`, reason `failed-this-tab:wgsl-miss`, client Joined, world draws (`omw_wgpu_last_draws` gone, GL draws > 0) |
| OT3-1788 | sky root binds 1x1 maskMap default (`8b7011e1e`, engine) | **s1000** (sky/weather) and **s992** night walk | no `textures missing maskMap` line; `missingTextures=0` / `missTextures=0` across clouds, night sky and the moon views (before: 12 per sky draw) |
| OT3-1789 | <= 2 sync pipelines per frame, rest `createRenderPipelineAsync`, pending draws skipped (`38c892614`) | **s988** (vista, warm probe), **s992**, **s994** | `omw_wgpu_pipelines_async(1)` (started) > 0 on a cold boot, `(3)` asyncFailed = 0, `(0)` pending = 0 once settled; no frame > 250 ms `pipelineMs`; no page-unresponsive; after warm `pipelines_after_warmup` <= 12 |
| OT3-1790 | request adapter `maxTextureDimension2D` capped 16384 (`1548fcf72`) | any WebGPU boot logs it; **s1712 leg B** (the page's caps lifted: with them no window under 12:1 reaches 8192 px, so on shipped settings this fix is a safety net) | log `[gpu] limits: maxTextureDimension2D=16384 (adapter 16384)` on the Arc (or adapter value if lower); canvas, surface and post targets all 9144x720, no WebGPU error, `missTextures=0`, draws > 200 |
| OT3-1799 | the canvas element's size is clamped to 5.5 MP (`cf88d2e18`) + `hf15-canvas-one-owner.diff` | **s1712 leg A** (DPR 3, 1280x635 -> 1280x720, the live 36 MP sequence); `canvasclamppage.test.ts`, `canvasoneowner.test.ts` | canvas <= 5.5 MP at the window's aspect; the last `[gpu] surface configured` **and** `[gpu] post targets` have the canvas's size; a 9144x3936 write is clamped; draws > 200. Without the one-owner fix: "the engine draws 8001x4500 (36.0 MP) behind a 3128x1760 canvas" |
| OT3-1791 | bootquiet.lua: actors at 0,0 AI off until the restore teleport (`dafccc3a2`, client Lua) | not WebGPU-specific; Lua runner covers it; harness: **s178** (restart rejoin) / any returning-character join, plus new **s1713** if s178 does not log it | client log `MP_BootQuiet on` then `off` (leave 0,0 / record applied / 30 s); no combat sound or hit events in the client log between boot and restore; never on the peer |
| OT3-1792 | loading-screen prewarm from localStorage, two boots same profile (`1cb6e8cc3`) | new **s1714** (two boots, one profile) | boot 1: `omw_wgpu_prewarm(0)=0` (idle, nothing recorded); boot 2: phase 2 (ready) or 3 (timed out, a FAIL for the Arc), `prewarm(1)` total > 0, `(3)` done == total, `(4)` failed = 0, loading hold <= 3000 ms; boot 2 `pipelines_async(2)` deferredDraws in the first 10 s < boot 1's; `?wgprewarm=0` leg: phase 0 |
| OT3-1793 | `[telemetry]` health fields + server counter (`cf31b339f`) | every WebGPU scenario (fields appear on the line); unit: `glperf`/`clientdraws` tests | `[telemetry] ... missModules= missTextures= missUniforms= skippedDraws= keptDraws= pendingPipelines= asyncFail= texSkipped=` on WebGPU, absent on WebGL2; `/metrics` shows the counter at 0 for the run |
| OT3-1794 | Options pins (`2add0d3e2`, engine + page) | new **s1715** | boot with a saved `settings.cfg` holding `max lights = 16`, `clamp lighting = true`, `wobbly shores = false`: page logs the dropped keys, world draws, `missModules=0`; Options Lighting/Water rows for the pinned keys disabled on WebGPU; Lighting "Reset to defaults" leaves max lights 32, per-pixel on, clamp off |
| permutation batch (pass 305/306/307 keys, in flight) | adds GEQUAL flora, real-unit glow/env, Frost/Lightning Shield, Alteration/Mysticism area keys | **s994** (far shore), **s1280** draw-up, new **s1716** (flora + spell VFX) | 0 `wgsl miss` with the 10 pass-306 keys and the pass-307 VFX keys present; s1716 views each draw > 0 with `missModules=0` |

## 2. Existing regression set on the same bake (gate list)

s1010 (post), s1011 (GUI), s1012 (depth), s1013 (soft), s1000 (sky/weather), s1001 (water), s1002 (shadows),
s1613 (fallback, both legs), s1614 (iGPU cap, webgpu), s988 (vista warm probe), s992 (walk, `HARNESS_RENDERER=both`),
s994 (far shore), s1280 (draw-up). s989/s990 are measurements (`MEASURE_ON=1`), run after the gate list for the
frameMs ratio, not as pass/fail. Order: s1613 and s1711 last (they write `sessionStorage` fallback marks; each
launches a fresh profile anyway).

## 3. New scenario specs (s1711-s1716; s1710 is taken)

All: one retail client unless noted, Seyda Neen start, `?renderer=webgpu`, 1280x720, `TEST_HOOKS=1` engine.
Pinned without a browser by a `server/test/s17xxplan.test.ts`, like s1614.

- **s1711 wgsl-miss fallback (OT3-1787).** A full bake has no miss to trigger, so the scenario feeds the page's own print hook
  (the path OT3-1787 watches): after Joined, `window.Module.print('[gpu] wgsl miss: compatibility/objects.frag 0123456789abcdef')`, with
  `allowRendererFallback: /wgsl-miss/`. Assert `[renderer] webgpu failed: wgsl-miss ... reloading on webgl2`, the
  reload decides webgl2 with reason `failed-this-tab:wgsl-miss`, Joined again. Control leg: `... wgsl miss:
  sky.frag ...` (not a scene template) must NOT reload within 15 s.
- **s1712 canvas size past the budget (OT3-1799 + OT3-1790), rewritten in pass 321.** One retail client, three boots, about
  6-8 min (estimate). Written and checked without a browser (`server/test/s1712plan.test.ts`, 3 tests); **not run**.
  - *Viewport:* CDP `Emulation.setDeviceMetricsOverride` (`mobile: false`), as s991's tablet view does. It sets width and DPR
    exactly, works headless, survives a reload, and a second call is a real `resize`. `--force-device-scale-factor` cannot
    change in mid-run.
  - *Leg A, caps as shipped:* DPR 3, 1280x635, reload, join; then 1280x720. Assert the OT3-1799 row at boot and after the
    resize, then write 9144x3936 to the canvas in one task and read it back.
  - *Leg B, caps lifted:* 9144x720 at DPR 1 (6.6 MP, est. 0.7 GB of post targets; 9144x3936 would want 3.9 GB of the Arc's
    8). Assert the OT3-1790 row. SKIP with a NOTE when the adapter reports < 9144.
  - *What lifts the clamp:* only `window.__maxPixels` and `window.__maxRenderPixels`, set by `newDocScript` when the URL has
    `s1712=lift`. `?ss=` and the DPR cannot: both end at `__maxRenderPixels`. No page switch exists, and none is needed.
- **s1713 quiet join (OT3-1791)** only if s178 lacks the log: character logs out mid-fight at Seyda Neen bandits,
  logs back in; assert `MP_BootQuiet` on/off order and zero `[combat]`/hit sound lines before the restore teleport.
- **s1714 prewarm two boots (OT3-1792).** One persistent `userDataDir`, same account, same engine. Boot 1: walk
  the s992 first 3 views, record `prewarm(*)`, `pipelines_async(*)`, then close cleanly (localStorage flushed).
  Boot 2: read `prewarm(*)` once the loading screen drops and at Joined+10 s; assert the section-1 row. Leg 3:
  `?wgprewarm=0`, phase 0. Fail if boot 2 loading time grows by > 3.5 s over boot 1.
- **s1715 Options pins (OT3-1794).** `opts.newDocScript` seeds IDBFS's user `settings.cfg` (or the first boot sets
  it through the settings window and quits); boot 2 on WebGPU: assert the page log of dropped keys, the cfg after
  boot lacks them, `missModules=0`, draws > 0; open Options, read the pinned widgets' disabled state through the
  GUI test hook; press Lighting reset, read back the four values. WebGL2 leg: only `max lights = 16` dropped.
- **s1716 permutation views.** Poses (`_fixedpose.mjs`): Ascadian Isles flora (GEQUAL alpha-test trees), a
  glow-on-unit-1 lantern interior, an env-on-unit-3 armour NPC, then cast Frost Shield, Lightning Shield, an
  Alteration area and a Mysticism area spell (`mwscript:` AddSpell + cast). Per view: `missModules=0`, no `wgsl miss`,
  draws > 0; screenshot pair with `HARNESS_RENDERER=both` for parity review.

## 4. Run plan (one lane, Arc)

1. Bake engine (`OMW_WEBGPU=1 TEST_HOOKS=1`) + tier2 from the head with OT3-1787..1794 and the permutation batch;
   `grep -c omw_wgpu_prewarm play/openmw.data` style check that the engine carries the probes.
2. Pinned sweep worktree; `SCENARIOS="s1000 s1001 s1002 s1010 s1011 s1012 s1013 s988 s994 s1280 s1614 s1712 s1714 s1715 s1716"`,
   then `HARNESS_RENDERER=both SCENARIOS="s992"`, then `SCENARIOS="s1613 s1711 s178"`.
3. Grep every client log for the section-0 strings; one table per ticket on Plane, then INDEX/GATE-EVIDENCE.
Cost: about 2.5-3 h at one lane. Before step 1: apply `hf15-canvas-one-owner.diff` and `hf15-s1712-r2.diff`. On a bake without the
first one, leg A asks the Arc for about 3.9 GB of targets: run s1712 last then, and expect it to fail.

## 5. What the proof runs say so far (passes 323 and 324; 2026-12-22, 19:25 UTC)

Two candidates ran on WebGPU on the Arc: `0bc4bf81a` until the afternoon, `2e333f582` since the evening (it goes on through the night). **None of the scenarios that judge graphics has run yet** (s1711, s1714, s1613, s1998, s2001; then the picture runs and s1770 with 30 bots; s1716 is on neither list). An earlier batch today on `351078be5` failed s1711, s1712 and s1713: s1711 because the scenario looked in the wrong place for the page's line (`3f244df60`, `36fe33ca9`), the other two because the browser stood still after a scripted reload (`d568d5901`). The control half of s1711 passed: one missing sky shader leaves the game on WebGPU.
**A log keeps the browser's own lines only when a scenario fails**, so "passed" says nothing about the picture. No `[telemetry]` line is in any of these logs.

| candidate | passed | failed |
|---|---|---|
| `0bc4bf81a` | s80 s98 s1719 s1831 s1334 s1709 s1725 s1812 | s1713 s1717 s1726 s1811 s1813 |
| `2e333f582` | s80 s98 s1713 s1719 s1851 s1726 s1749 s1781 s1951 s1952 s1705 s1706 s1801 s1782 s1811 s1813 s1604 s1993 s1995 s2013 s1405 | s1997 (its own reading, fixed in `af71973ea`); s1941, s1721, s2017, s1410 (none about the picture; s1941 was not read closely) |

| prediction (section 1) | seen | holds? |
|---|---|---|
| at most 2 pipelines made in one frame while playing (OT3-1789) | s1713: "worst 2" in all 7 lines | yes, there |
| at most 12 pipelines after the warm-up (OT3-1789) | s1713: 52 before, 8 after. `2e333f582`: 0.12 a frame in the first 5 s of s1721, then 0 | yes; not 0, which was WG6's older aim |
| a complete bake has no missing shader (OT3-1787) | **two missing on `0bc4bf81a`**: `e99c0390334dd4ab` and `089591c421cc5b5a`, s1811, frame 232, after a teleport. They belong to the world map's drawing. Fixed by OT3-2081 (`b012fd674`), which `2e333f582` has; none seen there | **no on the first, so far on the second** (pass 323 said "so far" too early) |
| shaders made ahead at the start (OT3-1792) | `2e333f582`, s1997: 39 of 39 landed, 0 failed | yes, once |
| no refused texture, no lost device, no reload on WebGL2 | none, apart from the ones s1997 injects | so far |
| sun mask (OT3-1788), 16,384 limit (OT3-1790), health fields (OT3-1793) | not in these logs | open |

**Frame times, corrected.** Pass 323 took `frameMs` of the `[gpu] perf frame` line for the frame. It runs only from the first draw to the handing over. The whole frame is the time of the window divided by its frames:

| | draws | whole frame | of it drawing | handing over |
|---|---|---|---|---|
| s1713, Seyda Neen | 1,214-1,643 | 40 ms | 24 ms | 0.8-1.0 ms |
| s1811, town | 1,404-1,473 (2,013 after the teleport) | 69 ms | 35 ms (51 after it, worst 235) | 0.8-0.9 ms |
| s1726, a room | 205-218 | 22 ms | 8.9 ms | 0.4-0.8 ms |
| s1721 on `2e333f582`, first 5 s | 1,366 | 159 ms | 87 ms (worst 667) | 0.55 ms |
| the same, 5 to 10 s | 1,783 | 91 ms | 44 ms | 0.59 ms |
| the same, 10 to 15 s | 1,393 | 54 ms | 29 ms | 0.55 ms |

**One draw costs 23 to 28 µs of the main thread** in 13 windows of s1410 on `2e333f582`, from 480 to 1,283 draws (measured, on a loaded machine; the 14th is the loading of the world, 57). So a town of 1,200 draws is 26-30 ms of drawing in a frame of
51-56 ms, a room of 500 is 12-14 of 29-36. Once the world stands **no window made more than 0.01 pipelines a frame**: over minutes of play, new shaders are not what costs time. Fewer draws, and draws that are kept (OT3-2234, 2246, 2250), are.

**Not a verdict on speed:** the load average was 45 to 100 on 32 cores, and every draw was built anew in every frame. In all these runs **no draw was kept from one frame to the next**, because the Linux driver reports 32 texture units and the bridge took the shadow and sky
units from the end of that list (OT3-2234, `fb7f1ec14`, not in either candidate). Windows and Mac players were not hit by that cause; two others (OT3-2246, OT3-2250) hit every browser. Judge draw cost on the next bake.

**The half-second frames of s1726 have an explanation, not yet a measurement.** OT3-2219 (`7682a73c1`, finding 826) found that on WebGPU every program was *also* compiled and linked on a hidden WebGL2 context, with the game stopped, about 25 of them in the first frame
of the world. s1726 shows its half second in just such a frame, with 1 to 2 pipelines made. Neither candidate has the fix. Two things to read on the next bake: s2093, written for it, and the page's own count, which says nothing about WebGPU today. The draft
`hidden-gl-links-counter.diff` adds it: `programsNew`, `linkMs` and `linkMaxMs` then cover the hidden context, and 0 is the proof.
On live WebGL2, where the same link is visible: 78 programs in 37 windows, 18.7 ms each, the worst 399 ms (measured).

The failures on `0bc4bf81a` were not about the picture either: a log line read wrongly (s1713, `0eb140d52`), a spell the server refuses (s1717, `e0b8f6e9f`), the login repair (s1726, `0ec72ba60`). s1713, s1726, s1811 and s1813 have passed since on `2e333f582`.
4 of 12 boots stood about three minutes on the loading screen (OT3-2223, `8c5a781ca`): leave such boots out of any loading time.

## 6. The rehearsal of `fa9f1157` on the Arc: where a frame goes (pass 328, 2026-12-22)

> **Corrected by pass 329** ([`perf-kept-draws-what-moves.md`](perf-kept-draws-what-moves.md)). `fa9f1157` does not contain findings 1320 to 1322, so it cannot show what they save. What "moves" in a still room is people. The kept share and
> the counts of `moved` below come from **rooms**, not from outdoor views: no outdoor view on high has that line in these logs. The 480 is a window during a load. The single frames of 155 to 216 ms were taken 4.5 to 7 s after a journey, in all four views, and look like refused
> records, not like the looks.

Read from `~/opentes3-work/logs/rc-fa9f1157/` (s2005 in `lightlooks.log`, 21:00 UTC, and the `[gpu] perf` lines of the other runs). WebGPU, Arc A750.

**What these logs cannot say.** There is **no graphics time in them at all**: s2005 starts with `gputime=0`, and `drawMs=0` means "not measured". The time of OSG's cull is not in them either. The machine was
overloaded: load average 68 to 72 during s2005, 94 to 130 around it, on 32 cores (`sar -q`). So no absolute time here is a verdict; only shares and counts are.

| s2005, high, before any extra look | draws | frame, p50 | recording the draws | share |
|---|---|---|---|---|
| Balmora, moonless night | 3,250 | 86.3 ms | 48.5 ms | 56% |
| Balmora, afternoon | 2,418 | 74.8 ms | 40.2 ms | 54% |
| Balmora, moonlit | 2,206 | 69.2 ms | 37.1 ms | 54% |
| Vivec canton | 2,098 | 73.8 ms | 42.0 ms | 57% |
| Seyda Neen, morning | 2,088 | 67.4 ms | 34.3 ms | 51% |
| Seyda Neen, docks | 1,620 | 56.8 ms | 31.2 ms | 55% |
| canton waistworks | 1,078 | 40.2 ms | 21.6 ms | 54% |
| Arrille's | 674 | 31.9 ms | 15.6 ms | 49% |
| Balmora Mages Guild | 232 | 21.1 ms | 8.7 ms | 41% |
| Arrille's, **low** | 536 | 27.1 ms | 10.7 ms | 39% |
| Mages Guild, **low** | 168 | 17.6 ms | 5.3 ms | 30% |

- **The main thread is where the time goes, and it follows the number of draws.** Best straight line through 16 calm views: recording = 4.9 ms + 14.6 µs a draw; the whole frame = 15.4 ms + 24.1 µs a draw. So a draw costs
  about 10 µs more outside the recording (cull and the walk before it, a reading of the fit, not a measurement).
- **Handing the frame over is small** (0.4 to 1.5 ms), and playing back kept draws too (0.4 to 2.6 ms). No pipeline and no bind group was made in these windows.
- **Draws are kept now** (0 before OT3-2234): 70 to 77% in outdoor and large indoor views. In a small room on low it is 52 of 158, but only about 72 of those 158 belong to the scene; the rest are the interface and the last passes, which are never kept (read from the counts).
  The log's own reason for a scene draw that is not kept (OT3-2277) is nearly always `moved`: 95 to 480 a frame in the larger views, 13 in a small room; next `kind`, 5 to 29. **What moves there is not known**, and it is worth a look: it is the part no step before 3 takes away if it is people.
- With moonlight, contact shadows and warm lamps on, single frames of 155 to 216 ms came in the four night views, without more draws and without new pipelines. Cause unknown; the load cannot be ruled out. OT3-2458 makes s2005 name them.

### Against 2026-12-01

Then (quiet machine, `docs/WEBGPU.md` round 10): a street 1,762 draws, 31.8 ms (written as Balmora; the profile's position is Seyda Neen, pass 331): cull 7.4, recording 14.7 (8.3 µs a draw), the rest 10.5.

Absolute times cannot be compared, but recording against everything else in the same frame can, roughly: it was **0.86 to 0.92** then and is **1.03 to 1.32** outdoors tonight. If the rest of the frame is taken as the
yardstick for how slow the machine was (about twice), a draw costs about 8 µs again. **So what kept draws were expected to save does not show** (23 to 40% a draw on the bench, `docs/WEBGPU.md` round 11). Reasons that could hide it: other views and hour, a longer view
on high, more looks, load that hits one part harder than the other. This is a warning, not a finding: **s2581 on an idle machine must read this first**, since step 1 of the rebuild rests on the same idea (draws that are recorded once).

**For the rebuild:** the logs agree with its order. Fewer and cheaper draws on the main thread first. Nothing here says whether graphics time is a limit anywhere, and on small laptops nobody knows.
