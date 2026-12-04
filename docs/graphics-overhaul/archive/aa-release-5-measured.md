# Edge AA on release 5: it runs, it works, and s1068's failures are its own detectors

Area: anti-aliasing. Priority: **P1** as part of OT3-1068 (no new ticket). Follows `frames-release-2c-read.md` (the
no-AA baseline) and pass 18's correction (the technique never parsed before `e0a2ba654`). Read 2026-12-01 (twenty-first
standing agent, pass 24) from `~/opentes3-work/logs/aa-1094ea84.{out,log}` and the frames in
`.claude/worktrees/sweep-1094ea84/wasm-build/harness-out/edge-aa/` (s1068 on `1094ea849`, WebGL2, `SMOKE_GL=angle-gpu`
on the Arc, one lane, 13:49-14:04 UTC). The pixel figures were recomputed with a scratch Python copy of
`wasm-build/edge-aa.mjs`'s `hardSteps` and `edgeChange` (same thresholds: step 40, share 0.75; changed 6, edge 24);
nothing in the repo.

## The pass loads

- `Failed parsing technique` and `Failed loading shader` occur **0 times** in the run's `.out` and `.log` (release 2c
  printed them on every boot). The `?postaa=0` boot says "edge antialiasing off". `e0a2ba654` fixed it.
- The shader (`openmw/files/data/shaders/edgeaa.omwfx`, the same in `fsroot/resources/vfs/shaders/`) is an FXAA-style
  pass written from Lottes' published description: contrast gate `max(EA_ABS 0.0312, EA_REL 0.125 x lMax)`, an edge
  search of 10 steps each way, sub-pixel term `EA_SUBPIX 0.5`. It runs before the GUI is drawn.

## It works: hard steps per 1,000 px (1280 x 633, the same size as the baseline)

| tier / view | off (this run) | release 2c no-AA baseline | on | fewer | upper 45%: off / on |
|---|---|---|---|---|---|
| high seyda-street | 10.7 | (none) | 6.4 | 40% | 21.7 / 13.2 |
| high seyda-shore | 7.6 | 10.2 | 5.0 | 34% | 14.6 / 9.9 |
| high seyda-coast | 22.6 | 25.4 | 14.6 | 35% | 38.6 / 25.1 |
| high balmora-rooftops | 27.1 | 28.1 | 14.0 | 48% | 33.5 / 17.7 |
| high balmora-east-bank | 24.9 | 25.4 | 12.4 | 50% | 23.4 / 13.0 |
| high balmora-street | 8.2 | 10.4 | 4.5 | 45% | 12.2 / 7.0 |
| mid seyda-street | 13.1 | 13.2 | 9.0 | 31% | 21.3 / 13.0 |
| mid balmora-rooftops | 27.1 | 25.6 | 14.9 | 45% | 28.6 / 14.9 |
| low seyda-street | 15.9 | 16.1 | 11.0 | 31% | 27.4 / 17.3 |
| low balmora-rooftops | 22.7 | 21.7 | 12.5 | 45% | 18.8 / 10.1 |

- The "off" frames reproduce the release 2c baseline (upper band within 0-1 per 1,000 px at every pose), which
  confirms pass 18: release 2c's "on" frames had no AA.
- Every "on" frame is far below the baseline (rooftops 14.0 against 28.1, the cross-check of the frames note's step 6
  wanted "under about 24"). The "back" frames (AA on again after the off window) give the same counts as "on" within
  0.1, so the toggle is clean.
- The scenario's own figures agree (31-50% fewer hard steps, the `EDGE` gate's 15% easily met).

## Why s1068 still says FAIL (none of it is the pass)

1. **"Texture detail softened" (flat pixels changed over 3%) on all ten views is mostly motion.** The off and on frames
   are 10 s apart. Between the "on" and "back" frames, both with AA, the flat pixels change 4.3-26.7% in Seyda Neen
   (water, NPCs, the tree line in wind) and 1.1-8.0% in Balmora. Counting only flat pixels that did not move between
   on and back (change under 3 levels), the pass touches:

   | view | flat changed (scenario) | flat changed, still pixels only | mean change of those | over 16 levels |
   |---|---|---|---|---|
   | high seyda-street | 7.6% | 2.99% | 11.7 | 0.50% |
   | high seyda-shore | 4.6% | 1.58% | 9.9 | 0.19% |
   | high seyda-coast | 23.4% | 8.25% (water shimmer the mask misses) | 10.9 | 1.17% |
   | high balmora-rooftops | 4.3% | 3.67% | 9.1 | 0.18% |
   | high balmora-east-bank | 5.7% | 3.49% | 8.9 | 0.18% |
   | high balmora-street | 7.0% | 2.49% | 10.4 | 0.27% |
   | mid seyda-street | 6.7% | 2.62% | 9.2 | 0.19% |
   | mid balmora-rooftops | 3.9% | 3.25% | 9.0 | 0.17% |
   | low seyda-street | 7.1% | 2.68% | 9.8 | 0.26% |
   | low balmora-rooftops | 3.3% | 2.78% | 8.9 | 0.12% |

   So the real texture touch is 1.6-3.7% of the flat pixels, by 9-12 levels out of 255, with almost nothing over 16
   levels: at the 3% line on the still Balmora poses, well under it elsewhere. That is the sub-pixel term at 0.5 acting
   on texel contrast in Morrowind's 256 px textures, not a blur.
2. **"The GUI is anti-aliased" (975 of 4,750 HUD pixels) is the mask.** `hudCheck` builds the HUD mask from the
   shown-off against hidden-off frames, which also differ wherever the scene moved (the NPCs mid-screen, the water).
   The real widgets: the health/magicka/fatigue bars and the weapon and spell boxes (bottom left) have 87 of 4,878
   mask pixels changed, the map (bottom right) 0 of 1,885; a 3x crop of the bars off and on is identical. The other
   ~890 "HUD pixels" are scene pixels in the middle of the frame. The shader's header is right: the GUI is drawn after
   the pass.
3. **"Not a rendered scene"** on `high-seyda-shore-on`, both `high-seyda-coast` frames and `high-balmora-street-on`
   (182-197 colours, 8-21% one colour at 4 bits): the colour-count detector on views that are mostly water and sky.
   The frames are real (looked at: the Bitter Coast tree line over the bay at noon).
4. **"Back on, the picture is not the first one"** on high seyda-coast (SSIM 0.886, 0.7% differ): the water moved in
   20 s; the hard steps of "on" and "back" are equal (14.6 / 14.6).

## What it looks like (the zooms, and crops made here)

- **Geometry edges are clean:** Balmora's canal walls, the bridge arches, roof lines, the Bitter Coast trunks and rock
  outlines lose their stair-steps (the rooftops zoom).
- **Thin branches stay dashed.** Twigs under a pixel wide break into separate dashes with or without the pass (the
  seyda-coast tree line, cropped at 940-1160 x 150-330): a post pass cannot rebuild coverage the rasterizer never
  produced. Only supersampling (OT3-1138) or thicker far geometry fixes it.
- **The alpha-tested canopy fringe is a little softer but still noisy:** the leaf cards' cut-out edges flicker at
  range; `adjust coverage for alpha test = true` is already on (`settings-default.cfg:536`) and alpha-to-coverage needs
  MSAA, which WebGL2 cannot give under post (OT3-260).
- **Shadow stair-steps are untouched:** the black wedges below Balmora's rooftops keep their 6-7 px texel steps (the
  shadow map's texels, not geometry edges; OT3-1145's PCF and OT3-1048's cascades are the fix, and the near-black
  level is OT3-1146's night/shadow floor).
- The zoom chooser picked open water for seyda-coast (the largest change map), so the scenario's zoom of that view
  shows only waves.
- **Not covered by this run:** hair, star points and far candles. s1068 has only noon exteriors, so the skin note's
  K2, the night-sky note's N3 and the fire note's FL2 still wait for a frame.

## Cost

- Frame p50 on minus off (medians over the views): high +0.47 ms, mid -0.14 ms, low -0.05 ms; p95 deltas -1.2 to +1.2
  ms. All inside the run-to-run noise on the Arc, whose frame is CPU-bound (`renderer-parity-measured-overhaul.md`).
- The GPU timer gave no figure in this run ("GPU busy on null off null"), so the pass's own GPU time is still the
  estimate in `budget-realism-per-tier-combined.md` (0.3-0.6 ms on the reference iGPU at 1080p).

## How-to

Nothing here changes the pass for release 5: it works and its cost is under the noise. The work is to make s1068 able
to pass, and to cover what the pass cannot.

1. **AA1, s1068's flat test on still pixels** (`wasm-build/edge-aa.mjs` `edgeChange`, `wasm-build/mp-scenarios/s1068-edge-aa.mjs`
   `doView`): pass the "back" image too and skip pixels that differ by 3 or more between "on" and "back" (they moved).
   `flatShare` then reads 1.6-3.7% on this run. Raise `EDGE.maxFlat` from 0.03 to 0.04, or keep 0.03 and also require
   `meanFlatDelta <= 12`; that is the maintainer's look call (the pass softens about 3% of flat pixels by about 10
   levels). Add a unit test in `server/test/edgeaa.test.ts`: a synthetic scene with a moving block and a static edge;
   the moving block must not count.
2. **AA2, the HUD mask** (`hudCheck`): build the mask from two shown/hidden pairs 2 s apart (`hidden-off`, `shown-off`,
   then `hidden-off2`, `shown-off2`), keeping only pixels that differ shown against hidden in **both** pairs and are equal
   between the two shown frames (a static widget). On this run that leaves the bars, the boxes and the map, and the
   change is about 1-2% of them (their soft borders over the moving water) or 0. A pixel-exact rule should exclude
   the widgets' translucent borders (alpha under 1 in the GUI skin), or use a 2% allowance.
3. **AA3, the scene detector:** give the water-and-sky views (`seyda-shore`, `seyda-coast`, `balmora-street`) a
   `sparse: true` flag in the view table that lowers the colour-count floor (150 colours, 25% one colour at 4 bits),
   or judge "rendered" on the hard steps of the off frame (over 5 per 1,000 px means geometry is there). For the
   "back on" check, compare the hard steps (within 5%) instead of SSIM on views with water.
4. **AA4, zooms that show what matters:** add `zoom: { fx, fy }` per view, used instead of the change-map maximum when
   set: seyda-coast the tree line (`fx 0.73, fy 0.24`, a 220 x 180 box), rooftops as now. Add three views on mid and
   high: `seyda-street` at 23:00 (stars over the roofs: N3), a close NPC at 1.5 m (Fargoth's head: hair, K2) and the
   Balmora Mages Guild at night (`balmora-mages-night` from s1280: far candles, FL2), each with the AA on/off pair.
5. **AA5, the residue a post pass cannot fix:** thin branches and leaf fringes need supersampling: SSAA 1.5x (already
   in Options, `play/index.html` `__omwSetSSAA`) as the default on high only where telemetry says the frame is
   GPU-light (OT3-1138, after OT3-1134's `bound=` field). Shadow steps go with OT3-1145 and OT3-1048.
6. **AA6, only if AA1's still-pixel figure is judged too soft:** in `edgeaa.omwfx` (both trees) set `EA_SUBPIX` from 0.5
   to 0.375 and `EA_REL` from 0.125 to 0.166 (FXAA's published default threshold). Expect the still-pixel flat change
   to drop under 2.5% and the hard-step drop to stay over 30%; the gate is the same s1068 run. Every `.omwfx` change
   goes through `server/test/fxlexer.test.ts`.

**Test:** s1068 on the next bake with AA1-AA4: no `Failed parsing technique`, every view's hard steps down 30% or
more, still-pixel flat change at or under the chosen line, the HUD check pixel-exact on the widgets, the new zooms
read by eye.

**Cost per tier:** the pass: within noise on the Arc at all tiers (measured), 0.3-0.6 ms on the reference iGPU
(estimate), the same on low, mid and high. AA1-AA4 are scenario changes only (no runtime cost). AA5 (SSAA 1.5x) is
2.25x the pixels, high tier and GPU-light machines only. AA6 makes the pass cheaper (fewer pixels pass the gate).

## Implementation spec (pass 54, 2026-12-04)

State: the pass itself is shipped (OT3-1068, on since release 5, its boot check OT3-1214 done). What is left is
s1068's detectors, so the scenario can PASS and gate a later shader change. All of it is harness code in
`wasm-build/`; no engine change, no rebake, no peer rebuild. The harness's mp-script check is untouched, so it runs
on the current images (`morrowind:hbada13b8` / its tier2) from a sweep worktree with the commit cherry-picked.
One commit per ticket (OT3-1283, OT3-1289, OT3-1295, OT3-1300), in that order. Line numbers on `02521d82b`.

### AA1 (OT3-1283, LOOK CALL): flat change on still pixels only

- `wasm-build/edge-aa.mjs` `edgeChange(off, on, opts)` (`:156-180`): add an optional `still` image in opts
  (`{ still: back, stillMax: 3 }`). Inside the loop, when `still` is given and
  `max|on - still|` over RGB is >= `stillMax`, `continue` before counting (the pixel moved between "on" and "back";
  it says nothing about the pass). Return `movedPx` and keep every field's meaning otherwise.
- `edge-aa.mjs` `EDGE` (`:260`) and `viewVerdict` (`:261-270`): add `maxFlatDelta: 12` and judge
  `flatShare > maxFlat && meanFlatDelta > maxFlatDelta` (both must be over to fail). Keep `maxFlat 0.03`. The pass-24
  still-pixel figures (1.6-3.7%, 9-12 levels) then pass on 9 of 10 views and fail only a still Balmora pose that
  is really over both lines. The alternative, `maxFlat 0.04` alone, is the maintainer's call; the ticket stays
  LOOK CALL and the spec puts both numbers in the ticket comment.
- `wasm-build/mp-scenarios/s1068-edge-aa.mjs` `doView` (`:149-191`): the `back` image is decoded after
  `shotPng(c, backFile)` at `:168`; pass it: `row.change = edgeChange(b.img, a.img, { still: back })` (`:173`).
  Log `movedPx` in the per-view line (`:179`).
- Rollback switch: `EDGEAA_STILL=0` env (read beside `GATE`, `:80`) skips the `still` option: the old figure.
- Test (`server/test/edgeaa.test.ts`, beside `s1068 frames` `:275`): a synthetic 64x64 frame with a static
  stair-step edge plus a 16x16 block that moves 4 px between "on" and "back": with `still` the block's pixels are
  not counted (`movedPx >= 256`, `flatShare` equal to the no-block case); without it they are. A pure-texture
  change of 10 levels on 2% of flat pixels passes `viewVerdict`; 20 levels on 5% fails.
- Parity / measurement target: on the next s1068 run, still-pixel `flatShare` within 0.5 points of pass 24's
  table at each view (1.6-3.7%), hard-step drop unchanged (31-50%).

### AA2 (OT3-1289): the HUD mask from static widgets

- `edge-aa.mjs` `hudCheck` (`:191-209`): take an optional second pair `{ hudOff2, bareOff2 }`. A pixel is HUD
  only when `|hudOff - bareOff| >= hud` AND `|hudOff2 - bareOff2| >= hud` AND `|hudOff - hudOff2| <= still`
  (a widget that stayed put while the scene moved). Without the pair, today's rule (back-compatible for tests).
  Add `maxShare` 0.02 when the mask is built this way (the bars' translucent borders over moving water).
- `s1068-edge-aa.mjs` `checkHud` (`:133-147`): after `shown-off` (`:137`) wait 2 s and shoot `shown-off2`; after
  `hidden-off` (`:140`) wait 2 s and shoot `hidden-off2`; pass both. Two more PNGs and about 5 s, once a run.
- Rollback: `EDGEAA_HUD2=0` takes today's single-pair mask.
- Test: four synthetic frames where a "scene" block moves under the mask and a "bar" stays: the moving block is
  not in the mask (mask size = the bar), a blurred bar fails, an exact bar passes.
- Target: on pass 24's poses the mask holds the bars, boxes and map only (about 6,700 px at 1280x633) and the
  changed share is 0-2%.

### AA3 (OT3-1295): water-and-sky views are scenes; "back on" by hard steps

- `edge-aa.mjs` `EDGE_VIEWS` (`:39-46`): add `sparse: true` to `shore`, `coast` (Seyda Neen) and `street`
  (Balmora); `edgeAaPlan` (`:62-85`) copies it onto the view.
- `s1068-edge-aa.mjs` `doView`: both `pass.shot` calls (`:154`, `:161`) pass `dim: v.sparse === true`. That uses
  the existing dim rule of `_webgpuab.mjs` `shot` (`:155-179`) and `webgpu-walk.mjs` `isScene` (`:148`: over
  `NIGHT_MIN_COLOURS` 150 colours, one colour under 50% at 5 bits), which pass 24's 182-197-colour frames meet;
  a black, white or one-colour frame still fails. No new threshold.
- "Back on" (`:169-170`): on `sparse` views replace `toggleSame` with a hard-step test:
  `|hardSteps(back).steps - row.on.steps| <= 0.05 * row.on.steps` (new `backSame(on, back)` in `edge-aa.mjs`);
  other views keep `toggleSame`.
- Rollback: drop the flag from a view (the view table is the switch).
- Test: `backSame` passes 14.6 vs 14.6 and fails 14.6 vs 22; `edgeAaPlan` carries `sparse` for exactly those
  three views.

### AA4 (OT3-1300): fixed zooms and the night, hair and candle views

- `EDGE_VIEWS`: add `zoom: { fx, fy }` (centre, fractions of the frame); `coast` gets `{ fx: 0.73, fy: 0.24 }`
  (the tree line, pass 24's crop 940-1160 x 150-330 at 1280 wide). `zoomBox` (`:212`) takes
  `{ centre: v.zoom }` and returns the 160x90 box around it, clamped; without it today's change-map maximum.
- New views need their poses in `AB_SCENES` (`renderer-ab.mjs`) because `edgeAaPlan` looks them up there:
  `seyda-street-night` (same pose as `street`, an `hour: 23` field the scenario sets with `set gamehour` before the
  shot and restores to noon after), `seyda-fargoth-close` (1.5 m from Fargoth's head at the lighthouse road;
  hair, K2) and `balmora-mages-night` (s1280's `balmora-mages` pose, `drawup.mjs PLACES`, 22:00; far candles,
  FL2). Night views are `dim: true`. Only the first tier (high) takes them, so `edgeAaPlan`'s `rest` stays the
  cost views; `runMinutes` grows by about 3 min.
- Rollback: `EDGEAA_VIEWS` already narrows the list (`:84`).
- Test: the plan test (`:242`) grows to nine views on the first tier; a `zoom` view's box is centred on it.

### Run and gate (after the four commits)

- One run, WebGL2 then WebGPU, one lane, on the current images:
  `MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 HARNESS_RENDERER=both EDGEAA_GATE=1 SCENARIOS=s1068 ...`
  (needs an `OMW_WEBGPU=1` bake for the WebGPU half; WebGL2 alone otherwise).
- Expected: PASS with the gate on: every view's hard steps down >= 15% (measured 31-50%), still-pixel flat change
  under the chosen line, the HUD pixel-exact on the widgets, no "not a rendered scene". Copy
  `harness-out/edge-aa/` to `~/opentes3-work/logs/aa-<sha>/`.
- Then and only then AA6 (`EA_SUBPIX` 0.375, `EA_REL` 0.166, `edgeaa.omwfx` both trees: `openmw/files/data/shaders`
  and `fsroot/resources/vfs/shaders`, lines 30-34) can be judged by the same gate; that one is a rebake.
- Risks: the night views depend on `set gamehour` not being refused by `[time] scale = 0` / restSky personal
  (s1068 runs SERVER_RULES; s1280 sets hours the same way, so the path exists). The "still" mask hides real
  texture softening where the scene moves too; it is a lower bound, which is why AA1 keeps the mean-delta line.
- Cost per tier: zero for players (scenario only).

**Re-checked at 84a1a3eba (pass 96).** `wasm-build/edge-aa.mjs`, `s1068-edge-aa.mjs`, `renderer-ab.mjs` and the postprocessor: no commits since this spec (`0df371cdd`), every reference holds. The page's edge-AA default comment moved 3554 -> 3686 (about +130 lines from OT3-1535/1546/1547/1548/1549/1555). Tonight's merges: OT3-1538 (82dc48752, 9f5cc2bc3) makes Invisibility/Chameleon/ghost/fading effects really translucent on the web, so s1068's still set should not include a translucent actor in the hard-step count (alpha edges are blended, not stepped; counts are comparable only on runs that both have the fix). OT3-1546's ?expfog/?lightquad/?nightlift are off by default and change no geometry edges; never combine them with an s1068 on/off pair. OT3-1548/1549/1555: no interaction.

**Ready diff (pass 114).** AA1-AA4 as one harness-only diff: `~/opentes3-work/gfx-diffs-combined/rank3-aa-checks.diff`
at `ae643d672` (README section beside it; INDEX.md "Rank 3 patch"). AA1 takes the default above (3% AND 12 levels),
`EDGE_ALT_4PCT` holds the 4% alternative. AA4 ships the coast zoom and `seyda-street-night` only; the Fargoth close-up
and the Mages Guild night view wait for a recorded pose and an interior entry in s1068. One existing assertion (the
8-level texture blur) moved to a 16-level mean, since 8 levels now pass by design.
