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

## 5. First lines from the proof of `0bc4bf81a` (pass 323, 2026-12-22, 17:50 UTC; the run goes on for hours)

Ten scenarios have a result (passed: s80, s98, s1719, s1831, s1334, s1709, s1725; failed: s1713, s1717, s1726), all on WebGPU on the Arc. **None of them was written to judge graphics**: the
ones that are (s1711, s1714, s1613 in batch `gpu1`, then `gpu2` to `gpu4`, and s1770 with 30 bots) come later. **A log shows the browser's own lines only when a scenario
fails**, so everything below comes from three scenarios, s1713 (Seyda Neen, a cold visit), s1717 (two players) and s1726 (Caius's house). For the seven that passed, "no error seen" means nothing.

| prediction (section 1) | seen | holds? |
|---|---|---|
| at most 2 pipelines made in one frame while playing (OT3-1789) | all 7 lines say "worst 2" | yes, in s1713 |
| at most 12 pipelines after the warm-up (OT3-1789) | 52 before, 8 after | yes, in s1713; **not 0**, which is WG6's older aim |
| a complete bake has no missing shader (OT3-1787) | no `wgsl miss` in the three | so far |
| no refused texture, no lost device, no reload on WebGL2 | none in the three | so far |
| sun mask bound (OT3-1788), 16,384 limit (OT3-1790), prewarm on a second visit (OT3-1792), health fields (OT3-1793) | not in these logs | open |

**Speed, not a verdict** (load average 45 to 100 on 32 cores while it ran):

| | draws | frame time, mean of 5 s | worst frame | handing the frame to the GPU |
|---|---|---|---|---|
| s1713, Seyda Neen, high | 1,214-1,643 | 23.9-38.1 ms | 80 ms | 0.8-1.0 ms |
| s1717, two players | 410-834 | 12.3-21.8 ms | 53 ms | 0.45-0.7 ms |
| s1726, a room | 205-218 | 8.9-36.5 ms | 529 ms | 0.44-0.8 ms |

What can be taken from it: handing a frame over takes under 1 ms even at 1,600 draws; the rest of the frame is elsewhere. The three failures: s1713 waits for a log line that the scenario
got wrong (fixed by `0eb140d52`); s1717 ("nothing was tested") cast a spell the server refuses (corrected in `e0b8f6e9f`); s1726
("the package came back") met the login repair, which is no part of its check (`0ec72ba60`). None is about the picture; none has run again. The half-second frames in
s1726 are not explained. Another lane found that 4 of 12 boots stood about three minutes on the loading screen (OT3-2223, `8c5a781ca`): not a graphics fault, but leave such boots out of any loading time.

**No screenshots yet**, so no look has been judged. `phases=` (OT3-1825) is on the build, but its line is not printed into these logs: read it from s1770's own output.
