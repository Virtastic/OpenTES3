# The realism track's combined budget per tier and per GPU class, checked against live frames

Area: realism track (all of R1 to R9 and the notes since the conversion), performance. Priority: **P1** (the rule
below decides which realism items can ship on which tier at all; OT3-1134 and OT3-1127 move ahead of the GPU-heavy
items), **P2** (the field A/B kit). Researched 2026-12-01 (sixteenth standing agent, pass 19): every "Cost per tier"
line in the 25 current notes and the archived realism, AA, SSAO, tone-curve, shadow, water and terrain notes, summed;
the TIER table and the view-distance controller on `OpenTES3` (`7cff872cd`); the coordinator's frame split
(`renderer-parity-measured-overhaul.md`); and, new, **the live `[telemetry]` lines of play.opentes3.com since the
2026-12-01 11:05 UTC container start** (OT3-1074's `draws= progs= texb= gpuMs=` are live): 839 lines, four sessions,
read-only and aggregated here (no address or account kept). Related: OT3-1134 (GPU-aware tier), OT3-1127 (dynamic
resolution), OT3-1074 (the telemetry), OT3-1137 (GPU memory in the field), every realism ticket.

## What the field says (live, 2026-12-01 11:05-12:30 UTC)

Four sessions, all `tier=high`, all WebGL2. The page's `[gl] renderer:` lines sit under another session key (the join
failed again, as `perf-low-tier-laptops.md` found), but two of the sessions came from the one network that also logged
an **Apple M1** and an **Apple M5** GPU, and their numbers sort them: session A is GPU-limited, B is not. Medians of the
visible 5 s windows per cell:

| session | cell | fps | engine CPU ms (`frameMs`) | `gpuMs` | draws | programs |
|---|---|---|---|---|---|---|
| A (M1 by its numbers) | Seyda Neen, Arrille's Tradehouse | 60.0 | 8.3 | 9.0 | 823 | 29 |
| A | Seyda Neen exterior (-2,-9) | 41.6 | 23.9 | 26.6 | 1,256 | 140 |
| A | Balmora exterior (-3,-2) | 37.3 | 26.1 | 31.0 | 1,112 | 102 |
| A | Balmora, Guild of Mages | **49.6** | **10.9** | 35.4 | 590 | 31 |
| A | Balmora, Ra'Virr: Trader | 51.6 | 8.7 | 34.3 | 524 | 32 |
| A | Balmora, Guild of Fighters | 53.2 | 12.9 | 32.0 | 805 | 38 |
| B (M5 by its numbers) | Imperial prison ship | 60.0 | 4.6 | 8.5 | 247 | 23 |
| B | Seyda Neen, Census and Excise Office | 60.0 | 6.9 | 8.6 | 488 | 35 |
| B | Seyda Neen exterior (-2,-9) | 59.5 | 16.6 | 18.5 | 2,306 | 148 |

What it means:

1. **`gpuMs` on Apple is not a budget number.** Session B renders 60 engine frames a second (`pumps=60`) with
   `gpuMs` 18-20: more GPU time per frame than the frame interval. On a tile-based GPU (Metal under ANGLE) one frame's
   vertex work overlaps the previous frame's fragment work, so a `TIME_ELAPSED` bracket spans more than the frame's own
   cost. Use it as a relative number on one machine only; the bound test is the one `perf-low-tier-laptops.md`
   proposed: **fps well below `min(60, 1000 / frameMs)` means GPU- or compositor-bound**.
2. **Session A is GPU-bound in Balmora's interiors**: the engine needs 9-13 ms a frame (room for 77-110 fps) and gets
   50-53. Its exteriors are CPU-bound (26 ms engine, 37 fps). Arrille's Tradehouse ran at 60 on the same GPU with
   more draws (823), so the interior cost is per pixel, not per draw: the Balmora guild halls carry many lamps
   (32 per object since OT3-1045, all run in the per-pixel loop), shadows are on indoors, and a Mac renders at the
   4 MP cap. A probable cause, not yet a measurement (step 4 of the how-to settles it).
3. **So the realism track meets both limits on today's players.** An item that adds GPU time costs session A frames
   indoors at once; an item that adds CPU (draws, lights, a second scene pass) costs it frames outdoors. On the
   harness Arc the frame is main-thread bound with the GPU half idle (`renderer-parity-measured-overhaul.md`), which is
   why lab numbers alone undersell the GPU side.
4. The live atlas fields read `atlasMeshes=0` on every line: the atlas builds nothing live either
   (`atlas-retail-mip-chains.md`).

## Field, release 6 (live, 2026-12-01 15:48-16:02 UTC, pass 30)

The first player on release 6: one high-tier WebGL2 session in character creation, 159 lines (read once, counted,
no line copied). The page runs uncapped on this machine (164 fps in the prison ship: a high-refresh display), so
`fps` is the engine's own limit here. Medians of the settled 5 s windows (frames over 1 s, all data-stream stalls,
left out):

| scene | lines | fps | `frameMs` | `gpuMs` | draws | programs | `texb` |
|---|---|---|---|---|---|---|---|
| Imperial prison ship | 18 | 164 | 4.5 | 3.2 | 255 | 24 | 158 |
| Seyda Neen (-2,-9), first look | 8 | 76 | 12.7 | 7.2 | 714 | 144 | 750 |
| same cell, neighbours loading | 7 | 48 | 21.5 | 12.1 | 2,095 | 159 | 1,298 |
| same cell | 7 | 42 | 24.1 | 14.1 | 2,510 | 178 | 1,383 |
| same cell, settled | 61 | **29** | **34.7** | 20.7 | **3,351** | 294 | 1,913 |
| Census and Excise Office | 31 | 105 | 9.3 | 5.3 | 506 | 47 | 304 |

What it adds:

1. **Engine CPU scales with draws: about 8 µs a draw** on this machine (12.7 ms at 714 draws, 34.7 at 3,351; the four
   Seyda Neen rows lie on one line within 1 ms). `gpuMs` stays at 0.6 of `frameMs` throughout, so this player is
   **CPU-bound by draw count** in the first town, at 29 fps on a high tier, with a GPU that would give about 48.
2. **Seyda Neen's settled view is 3,351 draws**, 1.5x session B's 2,306 earlier today and 4.7x the first look.
   The view grows as the neighbouring cells stream in, with the same 13 actors. Session A (11:05) never reached it.
   The line does not say the view distance, so whether the controller (`viewdistctl.lua`, target 20 ms, steps down
   over 22 ms) stepped down and found it futile, or held, is unknown: add `vd=` and `vdWhy=` (its `s.vd`, `s.why`)
   to the `[telemetry]` line beside `draws=` (page only, free), as step 1 below already adds the GPU.
3. **So every realism item that adds draws or a scene pass costs this player directly** (R-3 below): a second shadow cascade's caster draws, planar water reflection's second scene, more groundcover. A
   1,000-draw addition is about 8 ms here, 23% more frame time. The draw levers (OT3-1073 terrain in one pass,
   OT3-1114 one draw per NPC body, OT3-1069 the atlas) come first; the atlas folds 100 state sets here, at most 3%
   of the draws (`atlas-retail-mip-chains.md`).
4. Interiors are cheap for this machine (105-164 fps), so the interior realism items (MD1, I1, F4, the window
   shafts) fit its budget; exteriors do not, until the draw count falls.
5. **Pass 32 (live log read once at 16:31 UTC, last 24 h, counted, no line copied): the slope holds.** 523
   `[telemetry]` lines, all high tier, all in and around Seyda Neen (no low or mid tier, no Balmora or Vivec yet). The
   206 exterior lines (-2,-9 and -2,-8) split into three draw bands give `frameMs` 18.1 at 1,009 draws, 24.9 at 2,086
   and 34.7 at 3,349: **7.1 µs a draw**, the same line as item 1. In -2,-9, `gpuMs` p50 17.4 against `frameMs` 30.9
   (0.56), as before. The atlas grew further as the town streamed (up to 101 meshes, 203 merged, peak 2.3 MB). Still
   no `vd=` on the line.

## The combined cost, item by item (GPU ms at 1080p on the reference integrated GPU)

The reference GPU is the one the notes quote ("an iGPU": Iris Xe or Vega 8 class, about 2 TFLOPS, about 40-50 GB/s
shared memory). Numbers are each note's own estimate; ranges are kept. Situational items (only while a lava crater,
a light shaft or a fire effect is on screen) are listed but not summed.

| tier | item (ticket / note) | ms | kind |
|---|---|---|---|
| all | edge AA pass (OT3-1068, landed; runs from release 5) | 0.3-0.6 | post, bandwidth |
| all | dither + tone curve in `adjustments` (OT3-1104, OT3-1110 curve) | 0.05 | ALU in an existing pass |
| all | height haze E1 (OT3-1119, `fog-exterior-aerial-weather.md`) | 0.05-0.1 | scene ALU |
| all | sky S1-S3 and night N3-N6 (OT3-1141/1142) | 0.05 | sky ALU |
| all | clouds C1 (anisotropy) | 0.05 | sampler |
| all | water A1/A2/A4 (OT3-1147) | 0.02 | water ALU |
| all | foliage V1 + V3a (two-sided leaves, mip gain) | 0.03-0.06 | foliage ALU |
| all | windows W1/W4, lava L1, snow SN1, interior I1/F1/F2, effects S2/S3 | under 0.1 together | local |
| **low total** | | **0.6-1.0** | about half of it the AA pass |
| mid | RGBA16F scene (OT3-1110) | 0.2-0.5 | bandwidth |
| mid | half-res SSAO (OT3-1133) | about 1.0 | post |
| mid | soft PCF, 4 taps (OT3-1145) | 0.3-0.8 | scene fetches |
| mid | generated normal maps, half size (OT3-1157) | 0.1-0.3 | fetch + TBN |
| mid | PBR-lite without ambient specular, glass and metal classes | 0.2-0.25 | scene ALU |
| mid | triplanar steep terrain (OT3-1152) | 0.2-0.5 | fetches |
| mid | sparse groundcover to 15 m (OT3-1129) | 0.5-1.0 | fill |
| mid | haze colour E3, caustics A3, clouds C2, skin K1, sway | 0.25-0.35 together | ALU |
| **mid total** | (low included) | **3.4-5.7** | |
| high | GTAO instead of SSAO (OT3-1133) | +1.0-1.5 | post |
| high | god rays (OT3-1115) | 0.5-1.0 | post |
| high | bloom (OT3-1107) | 0.5-1.0 | post |
| high | eye adaptation (OT3-1109) | 0.1 | post |
| high | full PBR-lite, hair K2/K3, clouds C3 | 0.25 | ALU |
| high | dense groundcover to 30 m | +0.5-1.0 | fill |
| high | SSR on water views (OT3-1153) | 1.0-2.0 | post |
| high | interior lamp in-scattering F4 | about 0.5 | interiors only |
| **high total** | (mid included; SSR and F4 never both) | **6.7-12.5** | |
| situational | heat haze S7/L3, light shafts W3, SSIL I4 (2-3), CAS when the scale is below 1 (0.3-0.5) | | not summed |
| multiplier | SSAA 1.5x (OT3-1138) | x2.25 on everything per pixel | discrete GPUs only |

## The same totals per GPU class

Scaled by each class's shader throughput and memory bandwidth against the reference (post passes follow the
bandwidth, scene items the ALU); x1.95 at the 4 MP cap the page renders on Retina and 4K screens.

| GPU class (live examples) | factor | low | mid | high | high at 4 MP |
|---|---|---|---|---|---|
| old integrated (Intel UHD 630: live) | x3 | 1.8-3.0 | 10-17 | 20-38 | n/a |
| APU (Radeon Vega 8: live) | x1.3 | 0.8-1.3 | 4.4-7.4 | 8.7-16 | 17-32 |
| Apple M1 (live) | x0.7 | 0.4-0.7 | 2.4-4.0 | 4.7-8.8 | **9-17** |
| older discrete (GTX 980: live) | x0.3 | 0.2-0.3 | 1.0-1.7 | 2.0-3.8 | 3.9-7.3 |
| current discrete (Arc A750, RTX 3060 Ti, RTX 4080 Laptop, Apple M4/M5: live) | x0.1 | under 0.1 | 0.3-0.6 | 0.7-1.3 | 1.3-2.4 |

**Reading it against the field:** the live M1-class session already misses 60 fps indoors by GPU at the 4 MP cap,
and the high column would add 9-17 ms there: 50 fps would become about 30. The UHD 630 is on `tier=high` today
(memory picks the tier) and could not carry even mid. Current discrete GPUs and the M4/M5 carry all of high for less
than 2.5 ms, which their idle half-frame covers.

## The rules this gives

- **R-1. No GPU-heavy realism item reaches a tier before the GPU-aware tier (OT3-1134) and dynamic resolution
  (OT3-1127) are live.** Integrated GPUs (UHD, Iris, Vega, Mali, Adreno) take the low column; Apple M1/M2 base chips
  take mid; everything else follows memory. Dynamic resolution then absorbs what the column misjudges: a scale of
  0.75 cuts every per-pixel item (and today's interior lamp loop) by 44%.
- **R-2. Frame targets:** 20 ms (the view-distance controller's `M.TARGET`, 50 fps) on every tier; the GPU share of
  the realism track at most **2 ms on low, 5 ms on mid, 10 ms on high** after the tier choice and at the scale in
  use. The table says mid fits on every class the tier rule gives mid; high fits on discrete and M4-class GPUs only.
- **R-3. CPU-neutral bakes.** The frame is main-thread bound outdoors on every machine measured. A realism bake that
  adds CPU (water geometry reflections +1.5-3 ms, extra lights W2/L2, groundcover draws, K4 head refinement) ships
  with a CPU saving at least as large in the same bake: the atlas fix (A1), one draw per NPC body (OT3-1114),
  instanced statics (OT3-1125), WebGPU round 11. Per-pixel items do not need a partner on discrete GPUs.
- **R-4. Memory**, updated for OT3-1048 (shipped): shadow maps mid 2 x 2048 (32 MB), high 2 x 4096 (128 MB).
  The realism additions at 1080p: RGBA16F +8 MB (+16 at 4 MP), SSAO 2 MB, GTAO 4 MB, bloom 4 MB, SSR 4-8 MB,
  generated normal maps 0.5-2 bytes per resident texel (mid, half size), 2x textures high only. Low adds nothing
  but the dither.
- **R-5. Interiors count separately.** Session A's Balmora interiors are the slowest GPU case seen live; every
  interior item (I1 inverse-square, F4, I4 SSIL, PBR-lite per light, W2's extra lights) is judged on a lamp-dense
  interior at the 4 MP cap, not on the census office.

## How-to

### Step 1: join the GPU to the telemetry (page only, before anything else)

`perf-low-tier-laptops.md` Improvement 1, unchanged and still open: in `play/index.html` (OpenTES3), add
`gpu=<closed token>` (from the `[gl] renderer:` string or WebGPU `adapterInfo`: `intel-uhd`, `intel-iris`,
`intel-arc`, `amd-apu`, `amd`, `nv`, `apple-m1`, `apple-m2`, `apple-m3+`, `other`), `px=<scene width>x<height>`
(after `internal render scale`) and `ss=<factor>` to the `[telemetry]` line beside `omwGlPerfTelemetry` (:1180).
Server: `server/src/net/http.ts` files `gpu` as a closed label on `opentes3_client_gpu_frame_ms` and
`opentes3_client_draws_per_frame`; `server/test/clientdraws.test.ts` gains the token cases. Add a `bound=` field the
page computes per 5 s window: `gpu` when `fps < 0.8 * min(60, 1000 / frameMs)` and the tab is visible, else `cpu`.
Cost: nil at run time. Needs: an engine image rebuild for the page, a peer image for the server.

### Step 2: the tier rule (OT3-1134) and dynamic resolution (OT3-1127)

Both tickets carry their how-to. The order matters: OT3-1134's token list is step 1's, so its integrated-GPU cap
lands with no new detection code. OT3-1127's controller reads `bound=gpu` windows and steps `internal render scale`
through 1.0 / 0.85 / 0.75 / 0.6 at a pause (loading screen, door), never mid-walk; the CAS pass (OT3-1139) turns on
below 1.0.

### Step 3: a budget column in every realism A/B

For each realism bake: s989 `HARNESS_RENDERER=both` at the tier the item targets, with `MEASURE_THROTTLE` off and
`?glperf=1` (the default), records `gpuMs` before and after on the Arc; the delta times the table's class factor is
the item's cost on the live classes. An item whose scaled delta breaks R-2 for a tier moves up a tier. Record the
deltas in the item's ticket and in this note's table (replace the estimate with the measurement).

### Step 4: settle the interior lamp cost (cheap, decides R-5)

1. s989 (`wasm-build/mp-scenarios/s989-renderer-ab.mjs`) on the current TEST bake with
   `MEASURE_SCENES="Balmora, Guild of Mages;Seyda Neen, Arrille's Tradehouse"` (each needs an `AB_SCENES` entry in
   `wasm-build/renderer-ab.mjs`: a spot in the hall and two view yaws), `HARNESS_RENDERER=webgl2`, and
   `MEASURE_AB_QUERY` set in turn to `&maxlights=8`, `&maxlights=16`, `&maxlights=32` and `&noshadow=1`, at
   `MEASURE_WINDOW=2560,1600` (the 4 MP case) and `1280,720`.
2. Read `gpuMs` (Arc: a real per-frame number) per pose and setting. Expected if the hypothesis holds: the guild hall
   at 32 lights costs 2-4x Arrille's per pixel and falls toward it at 8-16.
3. If so, the interior cost belongs to OT3-1121/1122 (clustered lighting) and to the light cut, and the interior
   realism items are budgeted after it; if not, `?noshadow=1` tells whether the indoor shadow pass is the cost.

### Step 5: keep this table current

After each realism bake, replace the item's estimate with its measured Arc delta x class factor, and re-read the
live `bound=` split per GPU token from the server's metrics (`opentes3_client_gpu_frame_ms` by `gpu` and tier) once a
week of play has accumulated.

**Cost per tier of this note's own steps:** steps 1 and 3-5 cost nothing at run time on any tier (telemetry fields,
harness runs); step 2 lowers the frame cost on integrated GPUs (a lower tier and scale) and leaves discrete GPUs
unchanged. Download: none. Licences: none. **Needs:** step 1 an engine image (page) and peer image (server metric);
step 2 the same; steps 3-4 harness runs on an existing TEST bake (the coordinator's).
