# Approve the graphics patches (one page, OT3-1065 pass 118, refreshed passes 125 and 132, 2026-12-04)

**All pending decisions on one page: [`DECISIONS-PENDING.md`](DECISIONS-PENDING.md).**

Eight ready patches (pass 130) in `~/opentes3-work/gfx-diffs-combined/` (details: its `README.md`). None is applied. Every engine
item defaults ON and has a page flag that turns it OFF with no rebuild. Times are est. ms per frame from the 1 Dec A750
profiles (16.7 ms = one 60 fps frame). Rank 4 (OT3-1529, water refraction without the RTT) has no patch yet.

## Hotfix 13 (pass 207, 2026-12-04): what is applied and what is yours
- **Applied, waiting for the hotfix 13 bake (no approval needed):** the Group C batch, OT3-1110 steps 2-4 (`1bd7910d8`,
  all off by default), OT3-1185 (`d3330b62e`), OT3-1202/1220, OT3-1538, OT3-1649, OT3-1655.
- **Still waiting on you:** the 8 patches below plus K34 (low-tier caches) and K1 (unref image), and the 7 look diffs.
  `rank2-all.diff` and `look-OT3-1359.diff` were refreshed onto 1bd7910d8 (old copies `*.diff.pre207`).
- **Proof runs for hotfix 13** (`~/opentes3-work/hotfix13-graphics-proof.txt`): s990 with
  `MEASURE_LOOK_TICKETS=1175,1192,1157,1199,1216,1186,1186-dusk,1186-dawn,1115,1306,1335,1110`; s1280 interiors; a
  default-look sweep (the default picture must not move). OT3-1110's interior look and walk-out wait for OT3-1194
  (`rank6-parity.diff`).

## Maintainer brief (pass 190, 2026-12-04): read this first
- **For players:** steadier frames on both renderers, same picture; iGPU laptops stop hanging on boot; vanilla look back
  (interior fog, underwater range, lamps, self-lit effects, indoor pools); easing dawn/dusk; sharp HiDPI HUD; no minimap
  hitch on cell crossings. Every engine item defaults ON with a page flag to turn it off.
- **Est. saving (A750, 16.7 ms = 60 fps):** WebGL2 -5.6 to -7.5 ms, WebGPU -4.5 to -6.9 ms (rank1); -1 to -3 ms on
  crossing frames (rank10). Estimates until the proof runs.
- **One bake carries all:** one engine bake with a fresh WGSL rebake, plus one peer build (rank2's metric). rank3 is harness-only.
- **Stack:** all 15 diffs (8 patches + 7 look diffs) `git apply` rc 0 in order on `ca2caef63` (pass 189: 152 pass/0 fail,
  tsc 0, Lua 4347/0). Order: rank1, 2, 3, 5, 6, 6b, 7, 10, look 1237, 1273, 1288, 1359, 1350, 1233, 1651.
- **Three look calls (yours):** (1) OT3-1283 AA judge: >3% AND >12 levels (default), or >4% alone? (2) OT3-1515 TD2:
  linear-light sky mix, yes/no? (3) OT3-1450: (a) drop sky band, (b) report sky/ground apart (recommended), (c) as today?
- **Seven optional look diffs, off by default (yes/no each; flag, cost, bake, proof):**
  1237 splash `?splash=1` (page only, ~0 ms; proof s1011 on/off); 1273 shadow choice `?shadowslider=1` (bake, 0 while
  hidden; s1280 per choice); 1288 lamp reach `?lampreach=1.0..3.0` (page only, 1.75x stays default; s1280 Balmora night);
  1359 underwater wobble `?uwwobble=1` (bake, needs 1273, ~0.05 ms under water; U-series dives); 1350 Dwemer steam
  `?dwsteam=1` (bake, <0.1 ms; s1280 ruin stills); 1233 ground blood `?blooddecals=1` (bake, 24 quads, one draw; s1280
  combat on/off); 1651 blizzard wrap-around `?blizzardwrap=1` (bake, 0 ms; s1280 `solstheim-moesring-blizzard` walking on/off).
- **Eighth look call (pass 213), OT3-1672 interior shadows off on low:** `look-OT3-1672.diff`, page only (no bake): the
  low tier writes `[Shadows] enable indoor shadows = false` (vanilla's shadowless interiors; indoors only actors cast,
  from a fixed direction, and low's one map covers 7 m), mid/high unchanged, `?indoorshadow=0|1` overrides on any tier.
  Saves est. 0.2-0.4 ms per interior frame on low. Unlike the seven, applying it changes low's default. Test
  `indoorshadows.test.ts` (3 fail before, pass after). Stack (pass 213): 18 diffs apply rc 0 in order (1672 last, after K1)
  on `83fc5b52b`: 19 files, 185 tests 175 pass/0 fail/10 skip, tsc 0, Lua 4385/0. On `3c5b71cde` and `ea7b75085` the
  stack already breaks before 1672 (rank3-aa-checks on edgeaa after OT3-1300 d120f037c; rank2-all on play/index.html
  after the ripple/telemetry commits): the older diffs need a refresh, 1672 applies alone on `ea7b75085`. Proof after
  yes: batch item 33 on `&tier=low`.
- **Stack refreshed (pass 214, head `f2f47b525`): 17 diffs, rank3 dropped.** `rank3-aa-checks.diff` is redundant:
  all four pieces landed on OpenTES3 as their own commits (AA1 aaacef533 OT3-1283 with `FLAT_CHANGE_MAX = 0.04`, the
  4%-alone option; AA2 686f6bdb5 OT3-1289; AA3 5337d9aed OT3-1295; AA4 d120f037c OT3-1300, which also adds the close-NPC
  and interior night views rank3 left out). Old copy `rank3-aa-checks.pre214.diff`; it is out of `stack-check.sh`. The
  OT3-1283 threshold look call now reads: keep the landed 4%-alone line, or switch to >3% AND >12 levels.
  Refreshed (old copies `*.pre214.diff`): `rank2-all` (fuzz only, +/- lines unchanged), `rank6-parity` (configureFog
  context moved to `mFogViewDistance`; +/- lines unchanged), `rank6b-iw1` (fuzz only, unchanged), `look-OT3-1350`
  (one line: the head's meshfixes drop filter gained `!fix.mHide`, so the diff's line is now
  `... && !fix.mHide && !fix.mAttach`). The rest apply clean. `stack-check.sh` on `f2f47b525`: 17/17 apply rc 0,
  187 tests 177 pass / 0 fail / 10 skip, tsc rc 0, Lua 4389/0, stack-check rc 0.
- **Already applied, no approval needed (hotfix 11, proven by the next bake/sweep):** OT3-1220 friends' blood (5ad255233;
  21b579166 also needs a peer build), OT3-1202 blood on the body (67a3b7e3a, 0a347df90), OT3-1649 counters (WebGPU
  `pipelinesNew=`/`pipelineMs=` fefecc928; WebGL2 `programsNew=`/`linkMs=` fc382d15f; read with `compile-stalls.py`).
- **When NOT to apply a patch:** its off switch does not give back the base bake's picture or numbers. Hold that one, ship the rest.

## At a glance (pass 132, ninth row pass 194): nine patches, one line each

| # | patch | ticket(s) | one line | needs | maintainer call |
|---|---|---|---|---|---|
| 1 | `rank1-all.diff` | OT3-1503/1514/1513/1506/1502/1510 | smoother frames, same picture: -5.6 to -7.5 ms WebGL2, -4.5 to -6.9 ms WebGPU | engine rebake | none |
| 2 | `rank2-all.diff` | OT3-1499/1500 | iGPU laptops stop hanging on boot; FXC-broken WGSL cannot ship | engine + peer + fresh WGSL rebake | none |
| 3 | ~~`rank3-aa-checks.diff`~~ (dropped pass 214: landed as aaacef533/686f6bdb5/5337d9aed/d120f037c) | OT3-1283/1289/1295/1300 | harness only: s1068's edge-AA judge fixed so AA can be signed off | nothing | OT3-1283 threshold (head uses 4% alone) |
| 4 | `rank5-tod.diff` | OT3-1515 TD1+TD3 | dawn and dusk ease instead of kinking; sun disc fades on a curve | engine rebake | TD2 (linear-light mix) separately |
| 5 | `rank6-parity.diff` | OT3-1194/1326/1269/1171/1188/1312 | vanilla look back: interior fog, underwater range, lamps, light/particle clamps, self-lit effects | engine + WGSL rebake | none |
| 6 | `rank6b-iw1.diff` | OT3-1517 | indoor pools: no fake sun glint, 4 nearest lamps reflected | engine + WGSL rebake | none |
| 7 | `rank7-hidpi-hu1.diff` | OT3-1521 HU1 | sharp HUD and text on HiDPI screens; resize keeps SSAA | engine rebake | none |
| 8 | `rank10-localmap.diff` | OT3-1526 LM1+LM4 | a cell crossing draws each minimap segment once, not 4 times; no MSAA map target | engine rebake | none |
| 9 | `K34-lowtier-caches.diff` (pass 194, sha256 `ebd062822b6c`, not in the 15) | OT3-1654 K3+K4 | **low tier only:** sound cache 16/24 MB, preload cache 4/8 with no instances, composite maps 256; up to ~80 MB JS late in a session + ~25-60 MB GPU *est.*; `?lowcache=0` off | nothing to bake (page only) | composite 256 is softer distant land on low: approve or drop that line |

Details per patch (switches, costs, proof runs):

| patch | what the player gets | est. cost / saving | off switch(es) | needs | look call | proof runs after the bake |
|---|---|---|---|---|---|---|
| `rank1-all.diff` (OT3-1503/1514/1513/1506/1502/1510) | Smoother frames everywhere, same picture and sound | saves 5.6-7.5 ms WebGL2, 4.5-6.9 ms WebGPU | `?wgperf=0` `?wgfastbind=0` `?lightsets=0` `?glglue=0` `?alglue=0` `?glleaf=0` | engine rebake | none | s989/s990 `?glglue=check` (0 ibo mismatch); WebGPU parity `?wgfastbind=0` vs on; s1285 light A/B `?lightsets=0`; Balmora walk sound `?alglue=0`; `?glcount=1` `?glleaf=0` vs on; one `frame-profile.mjs` walk per renderer |
| `rank2-all.diff` (OT3-1499/1500; pass 175 sha256 `6d8227e6adf5`, old copy `rank2-all.pre175.diff`) | Integrated-GPU laptops stop hanging on boot (capped to 2048 shadows, vd 12288; pass 175: AMD APUs on WebGPU too, 780M/760M/680M by adapter description or PCI device id, RX cards stay uncapped); gpu class on telemetry; FXC-broken WGSL can no longer ship | 0 on dGPU; on iGPU trades shadow/vd for no hang | `?igpucap=0`, forced `?tier=`; `OMW_WGSL_FXC_CHECK=warn` | engine image (page) + peer (metric) + **fresh WGSL rebake** (every local bake is stale, 3 modules flagged) | none | harness `[tier]` line shows `gpu=dgpu`, no `cap=`; settings.cfg unchanged; real proof only on an iGPU laptop (no DEVICE_HUNG, first 26 frames < 700 ms) |
| `rank3-aa-checks.diff` (OT3-1283/1289/1295/1300) | Nothing in game: fixes s1068's edge-AA judge so the AA pass can be signed off | 0 | `EDGEAA_STILL=0`, `EDGEAA_HUD2=0`, `EDGEAA_VIEWS` | nothing (harness only, current images) | **OT3-1283: "Fail a view's flat change only when it is over 3% AND over 12 levels (default), or over 4% alone?"** | `EDGEAA_GATE=1 SCENARIOS=s1068`, 1 lane, no retry: hard steps -31..50%, HUD mask ~6,700 px |
| `rank5-tod.diff` (OT3-1515 TD1+TD3) | Dawn and dusk ease in and out instead of kinking at each key hour; sun disc fades on a curve | 0 | `?todease=0`, `[Game] web ease time of day` | engine rebake | TD2 (linear-light mix) left out: **"Mix sky colours in linear light (TD2), yes or no?"** (separate, not in this patch) | s990 time-lapse `?todease=0` vs on: identical at 7:15, 13:00, 18:30/19:07, 1:00; differ only between |
| `rank6-parity.diff` (OT3-1194/1326/1269/1171/1188/1312) | The original's look back: interior fog at 7168, classic underwater range, lamps not blinding by day, no over-bright model-less lights or particles, self-lit summon/ghost effects | est. 0 (low tier +0) | `?intfog=16384` `?fogboost=0` `?uwfog=0` `?daycap=0` `?mlclamp=0` `?pclamp=0` `?selflit=0` | engine rebake + WGSL rebake (new uniform/define) | none (vanilla parity) | stills per `?x=0` vs default: Arrille's + cave wall, dives 10/20/35 m, Balmora lamp noon/midnight, Ghostfence, candles + summon, Andrano ghost, Kogoruhn atronach; s989 pair for cost; exteriors with all off = base bake |
| `rank6b-iw1.diff` (OT3-1517) | Indoor pools lose the fake sun glint and catch the 4 nearest lamps | < 0.1 ms GPU in pool views | `?iwglint=0`, `[Water] web interior lamp glint` | engine rebake + WGSL rebake (vec4[4] arrays) | none | s990 exterior stills = base bake; pool pair NW/SE, torch over a pool |
| `rank7-hidpi-hu1.diff` (OT3-1521 HU1, pass 128) | Sharp text and HUD on HiDPI laptops (MacBook, 1440x900 at DPR 2: native 2880x1800 canvas, GUI scale 2.00 instead of 1.75 upscaled); no change on DPR-1 screens under 4 MP; resize keeps SSAA | scene pixels unchanged; +1.2 MP final blit and GUI fill: < 0.1 ms A750, ~0.2 ms iGPU; +5 MB framebuffer | `?nativeui=0` | engine rebake | none (vanilla HUD, sharper) | s1285 screenshots 1440x900 DPR 2, default vs `?nativeui=0`; s989 same viewport frame p50 within +0.1 ms; DPR-1 1280x720 s989 = base bake |
| `rank10-localmap.diff` (OT3-1526 LM1+LM4, pass 130) | Same minimap; a cell crossing no longer draws each new map segment 4 times (draw once after a confirmed draw, 30-frame bound) and the map camera loses its MSAA target | est. -1 to -3 ms on the crossing frames (mid), 0 between crossings | `?mapdraw=4` `?mapmsaa=1` | engine rebake (TEST_HOOKS for the counter) | none | s992 both renderers default vs `S992_QUERY='mapdraw=4&mapmsaa=1'`: `__omwLocalMap.draws/segments` 1.0 vs 4.0, minimap crop within 2/255, no black segment; s989 or s1549 crossing p95 with `&mapdraw=4` |

## K34 (pass 194, OT3-1654): ninth candidate, low tier only
- `K34-lowtier-caches.diff`: `play/index.html` + `server/test/webgfxsettings.test.ts`, no engine code, no rebake (the page
  is served, not baked into openmw.data). Figures and sources per setting in memory-budget.md "K3+K4 exact diff".
- `git apply --check` clean on 172b860b6 alone and on top of the 15 in stack-check.sh order; webgfxsettings + lookab
  42/42 both ways; the new test fails before. Proof after approval: one low-tier A/B (`?tier=low` vs
  `?tier=low&lowcache=0`), same poses, `[mem] usedMb/jsMb` per pose after 10+ min of play, plus a far-land still.
  **Pass 321:** the old `usedMb` was wrong. Use an engine with OT3-1819, one boot each, and compare the end of the route.

## Stack check (pass 193, fresh `git archive` of OpenTES3 ba3f4fead, after OT3-1655)
- First run: `rank2-all.diff` FAILED on `play/index.html` (OT3-1655 rewrote the `[mem]` `say()` line, so the
  hunk adding `gpu=` to it lost its context). Rebased that one hunk onto the new two-line `say()`; the added and
  removed lines are byte-identical to before (checked with a +/- line diff). New sha256 `f777e718de47`, old copy
  `rank2-all.pre193.diff`. rank1 and the look diffs that also touch `play/index.html` applied unchanged.
- After the fix: all 15 `git apply` rc 0 in order; union of 16 named test files **162 tests, 152 pass, 0 fail,
  10 skip**; `tsc --noEmit` **rc 0**; Lua runner **4347 passed, 0 failed, RUNNER COMPLETE**.
- `K1-unref-image.diff` (OT3-1653, not part of the 15, not applied) also `git apply --check`s clean on top of the
  stacked tree and on ba3f4fead alone.

## Stack check (pass 206, fresh `git archive` of OpenTES3 4a7fb77cc, after the Group C landing): 17 diffs
- Review of the seven diffs the Group C refresh regenerated with fuzz (rank1-all, rank3-aa-checks, rank6-parity,
  rank6b-iw1, rank7-hidpi-hu1, rank10-localmap, look-OT3-1273) against their `*.pre204.diff`, hunk by hunk: same file
  set and the same hunk count per file in every one; the +/- lines are identical except the test lines that the
  head now writes with `srcMatch`/`srcNoMatch` (one `import { srcMatch } from './srcassert'` added per test file), a
  one-for-one rename of `assert.match`/`assert.doesNotMatch` with the same regex and message. Context: every hunk
  keeps at least half its old context lines except rank1's `shaders.hpp` hunk, which now appends
  `mWebStableLightSets` after the PBR settings at the struct end (intended: still the last member of the `Shaders`
  category); `web stable light sets = true` lands under `[Shaders]` in settings-default.cfg. No misplaced hunk;
  nothing changed.
- All 17 `git apply` rc 0 in order; union of 18 test files **182 tests, 172 pass, 0 fail, 10 skip**; `tsc --noEmit`
  **rc 0**; Lua runner **4374 passed, 0 failed, RUNNER COMPLETE**. Stack rc 0.

## Stack check (pass 195, fresh `git archive` of OpenTES3 da7d751d3): 17 diffs
- `stack-check.sh` order is now the 15 plus `K34-lowtier-caches` then `K1-unref-image` (both opt-in by tier: low only,
  `?lowcache=0` / `?unrefimg=0|1`). Run under `ci/capped.sh 4` during the hotfix 11 proof (CPU light).
- All 17 `git apply` rc 0 in order; union of 18 named test files (adds `k1-unref-image.test.ts`) **182 tests, 172 pass,
  0 fail, 10 skip**; `tsc --noEmit` **rc 0**; Lua runner **4360 passed, 0 failed, RUNNER COMPLETE**. Stack rc 0.
- Post-proof measurement: gfx-batch item 44 (below in SESSION-LOG pass 195), reader `gfx-batch-read.mjs 44`.

## Stack check (pass 182, fresh `git archive` of OpenTES3 d5d526757)
- `stack-check.sh` on d5d526757 (after OT3-1220/1202, OT3-1642, OT3-1644, OT3-1646/1648, OT3-1650, the OT3-1074
  pipeline counter). First run: `rank1-all.diff` FAILED on `wg_perf_test.cpp` (OT3-1074 added `pipelineTotals()`
  just above `main()`, so BR1's `fastBind()` hunk lost its context). Rebased that one hunk (same 114 added lines,
  now placed above `main()`); nothing else in rank1 changed. New sha256 `04ef7f1ff853`, old copy `rank1-all.pre182.diff`.
- After the fix: all 14 `git apply` rc 0 in order; union of 15 named test files **160 tests, 150 pass, 0 fail,
  10 skip**; `tsc --noEmit` **rc 0**; Lua runner **4347 passed, 0 failed, RUNNER COMPLETE**, with "every mp/*.lua
  compiles under Lua 5.4, with and without its test hooks" and the 5.1/5.4 portable check `ok` on the stacked tree;
  `luac5.4 -p` on the stacked tree's 56 `mp/*.lua`: 0 fail. Engine C++/GLSL/WGSL: bake only.

## Stack check (pass 172, fresh `git archive` of OpenTES3 1545a7245)
- One command now: `~/opentes3-work/gfx-diffs-combined/stack-check.sh [repo] [rev]` (archive, apply the 14 in order,
  union of named server tests + `tsc --noEmit` + Lua runner, all through `ci/capped.sh`; never bakes or sweeps).
- All 14 `git apply` rc 0 in order (rank1, rank2, rank3, rank5, rank6, rank6b, rank7, rank10, look 1237, 1273, 1288,
  1359, 1350, 1233).
- First run found two stack-only breaks (pass 171 checked apply only): `webgpu-wgsl.test.ts` pins the omwfx list and
  look 1359 adds `underwaterwobble.omwfx` (1 fail); look 1237's new `look-splash-page.test.ts` failed `tsc` (a `.ts`
  import path, a `string | undefined` tuple). Fixed in the diffs: `look-OT3-1359.diff` gains the test-list hunk
  (sha256 `ae01d5d79392`), `look-OT3-1237.diff` two test lines (`9d27a013e3ed`); old copies `*.pre172.diff`.
- After the fix: union of 15 named test files **160 tests, 150 pass, 0 fail, 10 skip** (naga/WGSL bake absent);
  `tsc --noEmit` **rc 0**; Lua runner **4338 passed, 0 failed, RUNNER COMPLETE**. Engine C++/GLSL/WGSL: bake only.

## Stack check (pass 139, fresh `git archive` of OpenTES3 9e39a9877, includes cd39fe748)
- All eight `git apply --check` clean in order rank1 -> rank2 -> rank3 -> rank5 -> rank6 -> rank6b -> rank7 -> rank10,
  applied cumulatively. sha256 prefixes: rank1 `d49a1be66bdd`, rank2 `9eb2b8c788b8`, rank3 `0b3daf0501d2`, rank5
  `5b0bc87e9645`, rank6 `dfbd08651c88`, rank6b `b2caa272b9c9`, rank7 `daf37de43201`, rank10 `75afadfc8bbd`. No patch changed.
- Union of named tests via `ci/capped.sh` on the stacked copy (26 files: the pass 118/119 union + canvasplan,
  localmapdraw, webgpu-walk): **298 tests, 287 pass, 0 fail, 11 skip** (naga/glslang/capture/WGSL bake absent).
  `tsc --noEmit` **rc 0**. Engine C++ and GLSL/WGSL are checked only by the bake.

## Look calls: the maintainer's questions (pass 134)
- **Pair verdicts and the sky (OT3-1450), `renderer-pair-sky-band-decision.md`:** "WebGL2-vs-WebGPU pairs are
  shot minutes apart and judged over the whole frame, sky included. Should the pair verdict (a) leave the top fifth
  out, (b) keep today's whole-frame bar and report the sky band and the ground apart on every pair, or (c) stay as
  it is?" Recommended (b), plus keeping a failing run's pair frames. Fixture on the kept s1010 frames: the sky band
  differs 9.5-12.8% against 2.8-8.1% below it, and leaving it out moves a pair by at most 1.4 points, so (a) would
  not have saved the 17.1% s1010 msaa-bloom-inland fail (it needed a sky band over 45%). Ready diff in the note
  (harness only, no rebake, verdicts unchanged under (b)).

## Recommended order and bakes
Apply in this order (each step `git apply --check` clean on the one before): **rank1 → rank2 → rank3 → rank5 → rank6 →
rank6b → rank7 → rank10**. rank3 needs no bake and can run on today's images as soon as the sweep ends. **rank1, rank2, rank5, rank6
and rank6b share ONE engine bake** (plus one WGSL rebake and one peer build for rank2's metric). If a bake slot is
tight, bake rank1 + rank2 first (the perf and the hang), then rank5 + rank6 + rank6b (the look) on the next bake.

## If a parity run fails
Turn that one item off by its page flag in the page defaults (or its `[section] web ...` setting); do not revert the
patch. The other items still ship on the same bake. Open a ticket for the failed item under OT3-1065.

## Stack check (pass 118, on a fresh `git archive` of f694ab05f)
- All six `git apply --check` clean in the order above; rank6-parity and rank6b-iw1 also clean alone.
- **Found and fixed:** rank6-parity and rank6b-iw1 changed `openmw/files/shaders/...` but not the
  `fsroot/resources/shaders/...` copies the browser actually loads (OT3-248 guard in webgpu-wgsl.test.ts failed on the
  stack): the bake would have shipped without the clamp and lamp-glint shader edits. Both diffs now carry the
  header-free fsroot hunks (5 files and water.frag); old versions kept as `*.pre118.diff`. New sha256 prefixes:
  rank6-parity `dfbd08651c88`, rank6b-iw1 `b2caa272b9c9`.
- Union of the named tests via `ci/capped.sh` (webgpu-logic, webgpu-perf, webgpu-wgsl, renderer-select, glleaf-page,
  webgpu-opaque-depth, gpu-class, clientdraws, clientmemory, clientlog, lookab, edgeaa, webgfxsettings, scenedither,
  sunglare-webgl, webclamps, waterlamps, webgl2-water-reflection-clip, webgl2-water-shore, webgpu-water-depth):
  **253 tests, 242 pass, 1 fail, 10 skip** (skips: naga/glslang/capture not built). `tsc --noEmit` rc 0.
- The 1 fail is pre-existing on clean HEAD, not from the patches: webgpu-wgsl "default build untouched" rejects
  `deploy/build-prod.sh`, which since OT3-1500 runs `wgsl-bake.mjs` under `OMW_WEBGPU=1`. The test needs updating to
  allow that guarded call (a ticket, not a patch blocker).
- **Pass 119 mirror audit of rank1, rank2, rank3, rank5:** no miss (none touches a shader; fsroot/defaults.bin is
  regenerated from settings-default.cfg at link; the new glue JS and C++ units are wired by rank1's own link-openmw.sh
  hunk; no player text for play/l10n.js; server/web/index.html is the admin page, not a mirror). Patches unchanged.
  Restacked on 546ad770a: clean; union + webgpu-glquiet, texmipsplan, l10n: 273 tests, 261 pass, 1 fail (same
  pre-existing), 11 skip. tsc rc 2 on clean HEAD as well (webgpu-accept-sky.test.ts imports webgpu-walk.mjs with no
  declaration, OT3-1600), not from the patches.
- **Pre-existing failures fixed on the head (coordinator):** webgpu-wgsl "default build untouched" now allows the
  guarded WGSL rebake in build-prod.sh (2581884ac, OT3-1500), and webgpu-accept-sky's import of webgpu-walk.mjs is
  typed (a5da1213c, OT3-1600; tsc rc 0 again). From a5da1213c on, the union run should show 0 fails and tsc rc 0 with
  the six patches; any fail there is now the stack's.
- `renderer-msaa-alpha-test-foliage.diff` (OT3-1601, pass 120) is **merged**: the coordinator applied it to OpenTES3
  as c15bc2b0f (a bug fix, not a look change), and it rides hotfix 10. No approval needed; not one of the six.
- **Pass 121 restack on c15bc2b0f** (fresh `git archive` of OpenTES3 HEAD): all six `git apply --check` clean in the
  order above. util.cpp is untouched by the six, so no overlap with OT3-1601.
- Not checked on the host: GLSL compile and the WGSL bake of the new uniforms (the bake is their check).
- `renderer-atlas-shared-state-black.diff` (OT3-1450, pass 121) is **merged** as 281a3556c (a bug fix: s992's black wall
  panels), rides hotfix 10. No approval needed; not one of the six.
- **Pass 122 restack on 281a3556c** (fresh `git archive` of OpenTES3 HEAD): all six `git apply --check` clean in the order
  above (applied cumulatively). The atlas fix touches none of their files.

## Pass 125 refresh (2026-12-04, fresh `git archive` of OpenTES3 dd127b1d3)
- All six `git apply --check` clean in the order above, applied cumulatively. sha256 prefixes unchanged
  (rank6-parity `dfbd08651c88`, rank6b-iw1 `b2caa272b9c9`).
- **Already merged for hotfix 10, not part of this approval:** OT3-1601 MSAA alpha-tested foliage (c15bc2b0f) and
  OT3-1450 atlas black wall panels (281a3556c). Both are bug fixes and need only the hotfix 10 bake.
- **s90's +64 draws (OT3-1450 leftover):** attributed to b342a04af (OT3-1048: two shadow cascades, shadow distance
  1024 -> 4096 on high), see `perf-s90-draw-attribution.md`. Confirmation is batch item 41 (`41base` vs `41` with
  `S90_QUERY=&shadowmaps=1&shadowdist=1024`); the rebaseline diff `drafts/s90-rebaseline-ot3-1048.diff` applies only
  after CONFIRMED. Not a patch to approve; it does not change any of the six.
- **OT3-1604 (e6e85f366, harness only):** run-harness.sh now forwards OMW_* knobs and s90 has `S90_QUERY`, so item 41
  runs as written, with no `HARNESS_DOCKER_ARGS` workaround. Plane: Awaiting Bake/Sweep.

## Pass 128 (2026-12-04): seventh patch, rank7-hidpi-hu1.diff (OT3-1521 HU1)
- Clean on a fresh `git archive` of 9aff8816a and on top of the six (applied cumulatively). sha256 `daf37de43201`.
- canvasplan.test.ts fails 7/7 before, passes 7/7 after; neighbour page tests 93/0, stack union 89/0; tsc rc 0; node --check of the page scripts rc 0. Engine files are compiled only by the bake. Details in the diffs README.
- **Behaviour change to know (all players, also with `?nativeui=0`):** a window resize now keeps the SSAA factor the
  player chose (`__ssaaWanted`). Today a resize re-plans at the budget scale only, so SSAA silently drops to 1x until the
  setting is touched again. HU1 fixes that, but it means a player on 2x SSAA keeps paying for 2x after a resize (still
  capped by the 5.5 MP ceiling). `?nativeui=0` restores the old canvas plan, not the old resize drop.
- WebGPU audited in pass 129: the split (native surface, scene at `renderWidth/Height`, linear upscale in the final
  pass or `encodeBlit`) needs no extra change; the diff is unchanged.
- Shares the engine bake with rank1/2/5/6/6b. HU2 (fonts) and HU4 (GUI mips) are not in it; HU1 alone already makes the GUI scale integer on common laptops.

## Pass 130 (2026-12-04): eighth patch, rank10-localmap.diff (OT3-1526 LM1 + LM4)
- Clean on a fresh `git archive` of 017e4a810 and on top of the seven (applied cumulatively). sha256 `20a875f089cd`.
- localmapdraw.test.ts fails 7/7 before, passes 7/7 after; webgfxsettings 22/0 with it; stack 29/0. Host syntax check
  of localmap.cpp rc 0 native and with `__EMSCRIPTEN__ + OMW_TEST_HOOKS`. Details in the diffs README.
- Also carried s992's `S992_QUERY` (harness only), which batch item 20 needs. Pass 138: that knob is now on OpenTES3
  (`770f58f36`, together with pass 137's item 42 needs) and its hunks are gone from the diff (original kept as
  `rank10-localmap.pre138.diff`).
- Order: last, after rank7. Shares the engine bake with rank1/2/5/6/6b/7; independent of them (localmap.cpp, map
  settings and one page block are touched by no other patch).
- Risk to watch: the black-minimap history (localmap.cpp's comments). The camera now switches off only after its
  draw callback fired, which is stricter than the old countdown; a device that never fires it is bounded at 30 frames.
  A black segment in item 20 means `?mapdraw=4` in the page defaults, not a revert.

## Pass 138 (2026-12-04): one S992_QUERY knob, committed; rank10 no longer carries it
- The two drafts that both added `S992_QUERY` to s992 (pass 130's rank10 hunks, pass 137's `drafts/s992-query-knob.diff`)
  would have conflicted. One harness-only change is on OpenTES3 as `770f58f36` (OT3-1450): both clients' URLs, a leading
  `?`/`&` optional, logged on the pass line (`page switches ...`), recorded as `query` in `webgpu-walk/<renderer>.json`.
  No approval needed (scenario only, no rebake). `drafts/s992-query-knob.diff` is deleted.
- `rank10-localmap.diff` lost its s992 hunks and the S992_QUERY test case (6 files now, sha256 prefix `75afadfc8bbd`;
  original `rank10-localmap.pre138.diff`). `git apply --check` clean on a fresh `git archive` of `770f58f36`, and on top of
  rank1 -> rank2 -> rank3 -> rank5 -> rank6 -> rank6b -> rank7; on that stack localmapdraw + webgpu-walk tests 18/0.
- Batch items 20 and 42 need a pinned worktree that holds `770f58f36`; gfx-batch.sh's item 42 guard says so.
