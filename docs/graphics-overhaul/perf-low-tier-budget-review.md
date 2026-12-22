# Low-tier budget review of the ranked top 10 (pass 64, 2026-12-04)

Notes only. Checks every spec behind INDEX.md's ranked top 10 (and the two pass-58 notes beyond it) against
`~/opentes3-work/perf-budget.md`: a feature is on by default for a tier only if all new features together stay
within that tier's budget on s989/s990, and **low is +0** (only zero-cost or cost-saving changes on by default).
Source of each cost: the spec's own per-tier table or estimate (no run; nothing here is measured beyond what the
notes already cite).

## Result: three specs would raise the low tier's cost as written

| rank | spec | what it adds on low | status under the budget | what the spec must say |
|---|---|---|---|---|
| 10 | HB1+HB2 height-blended terrain transitions (OT3-1391, `terrain-texture-transitions-height-blend.md`, cost table) | +0.05-0.10 ms GPU on the reference iGPU (about 30 ALU a layer, 2-3 layers a pixel); its table puts HB1+HB2 **on low** | **VIOLATES** low +0 | default ON for mid and high only; low gets it only through the switch (`?terrainblend=1`), or after an s989 low pair shows +0. HB1 is a LOOK CALL anyway, so this changes the default, not the work |
| 10 | PL1 paged lamps and banners (OT3-1406, `paging-lamps-banners-beyond-active-grid.md`, step 4 and measurement target) | step 4 makes 20-40-unit lanterns survive the size cut **on low and mid**: +1-3 draws per town chunk past the grid | **conditional**: the note itself says the low default needs s989 to show +0 (target only names mid, +0.1 ms) | ship `pagelamps` default ON for mid/high, OFF for low until batch item 19 runs `s989 MEASURE_AB_QUERY=pagelamps=0` at `MEASURE_TIER=low` and shows +0 |
| 10 | CM1 composite map level 1 (OT3-1394, `terrain-composite-map-lod-border.md`) | +0-16 draws on low (estimate under 0.05 ms), but -11 MB GPU memory | **conditional**, and the spec already has the fallback (risk line: default 1 on mid/high only if low is over +0) | nothing new; batch item 17 decides it (`gfx-batch-read.mjs 17` prints OVER/WITHIN per tier; low uses `NOISE_MS`, default 0.3 ms, as its noise line). Item 17 must include a low-tier s989 pair: the batch's s989 runs at the tier the harness picks, so add `MEASURE_TIER=low` runs of 989base and 17 if the output has no `measure-renderer-ab-low.json` |

Beyond the top 10 (pass 58): **AP1** (`actors-low-tier-pop-in.md`) draws actors past 3072 units on low:
20-25 draws per actor, 5-15 more actors. It raises the low tier's cost by design; keep it OFF by default on low (an
opt-in switch), or pair it with OT3-1114's one-draw-per-body (rank 9) so the net stays +0. AB1 (smooth animation
transitions) is one matrix lerp per blending bone: CPU, near zero, but it is a cost; it needs an s989 low pair
before it defaults on there.

## Checked and within budget on low

- **Rank 1** (CPU savings bundle, OT3-1530 !5509 included): every item cost-saving.
- **Rank 2** (integrated GPUs): IG1/IG4 lower shadows and vd; the IG3 first-frames watchdog reads a timer for 60
  frames; telemetry fields are per-session. Zero or saving.
- **Rank 3** (post AA): measured on the Arc at low -0.05 ms p50 (`archive/aa-release-5-measured.md`), so it passes
  the budget as the budget is defined (A750 harness). Caveat: the same note estimates 0.3-0.6 ms on the reference
  iGPU at every tier. Watch the live `gpu=`/`bound=` telemetry (rank 2's OT3-1074/1500) for low-tier iGPUs; AA5
  (SSAA) is high only.
- **Rank 4** (refraction without the RTT, OT3-1529): replaces a whole scene cull+draw with a canvas-size colour and
  depth copy, only while water is in view: a net saving on every tier. Batch item 25's dry-view check also catches
  an RTT that costs when no water is on screen. One watch item: on a GPU-bound low iGPU at HiDPI the copy is
  bandwidth; still far below a scene pass.
- **Rank 5** (dark to light): measurement only.
- **Rank 6**: the RGBA16F scene and filmic curve are mid/high only (low stays RGBA8, `sky-time-of-day-colour-curves.md`);
  TD1-TD3 are CPU colour maths once a frame. The dither (OT3-1104, shipped on every tier) was judged on look only
  (item 8); its ALU cost was never put through an s989 pair. Tiny, but worth one low pair in the next s989 run.
- **Rank 7** (original's clamps): the bundle table says zero or negative cost for every tier; the interior-water IW2
  part already has its own low fallback (`web interior reflection detail = 0` if low costs > 0).
- **Rank 8** (HiDPI UI): the scene keeps its pixel count; low keeps `__guiScaleMax = __guiScale`; the doll RTT is
  capped at 1024 with no MSAA on low and draws only while the inventory is open.
- **Rank 9**: OT3-1114 saves draws; OT3-1191's cut class is one comparison in `LightCut::select`.
- **Rank 10, LM1+LM4**: cost-saving. **The S bundle** (OT3-1530): no per-tier cost stated for its terrain-preload
  and paging-LOD parts (!5532/!5554, !5470); its bake needs one s989 low pair before the bundle defaults on, like
  the rest.

## Follow-ups

- INDEX rank 10's line now says HB1 and PL1 are mid/high by default (low opt-in) pending a low s989 pair.
- Batch: items 17 and 19 need a low-tier pair (`MEASURE_TIER=low`); the reader already applies low +0. Pass 65
  added 17's (`989base-low`, `17-low`); 19 still needs its bake.
- Plane: comments on OT3-1391 (HB1 low default) and OT3-1406 (PL1 low default) posted in pass 65.
- The two watch items are measure-planned (pass 65): batch item 26 (post AA cost on low, plus a 1080p pair projected
  to an iGPU) and item 27 (dither cost on low); `gfx-batch-read.mjs 26|27` applies low +0 and the iGPU projection.
