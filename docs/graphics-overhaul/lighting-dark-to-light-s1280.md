# "Dark to light": what s1280 must capture to settle the maintainer's complaint

Area: lighting / measurement. Tickets: OT3-1032 (the draw-up and its fixes, Awaiting), OT3-1042
(shadow fade, 87c2a84a), OT3-1045 (light pops, 9058ab79), OT3-1049. Priority: **P0** (the
maintainer's own complaint; a bake that carries both fixes now exists; the changes below are to the
scenario only, no rebake).

## Status (2026-12-01)

- **s1280 has never produced output.** `~/opentes3-work/logs` holds no `drawup` directory and no
  s1280 log; every sweep lists it as `SKIP ... a measurement scenario (set MEASURE_ON=1)`.
- **The bake to run it on exists:** `bake-ha3dfd33` finished 2026-12-01 04:06 UTC from head
  7cc68555, engine and peer both OK, wgsl regenerated. 7cc68555 contains 87c2a84a (radial shadow
  fade) and 9058ab79 (32 lights); neither is in 88b3e8a1 (the live RC). chain17 was stopped by the
  coordinator for OT3-1078 (a combat bug), which does not touch rendering, so a MEASURE_ON s1280 on
  those images is valid evidence for the shading question.
- **What the code already does** (`wasm-build/mp-scenarios/s1280-visual-drawup.mjs`,
  `wasm-build/drawup.mjs`): six exteriors and three interiors, noon/dusk/night, Clear forced, an
  anchor still plus three 200 ms-cadence sequences (still, 360 degree turn, 5 s walk) per place, and
  detectors for pops, flips, seams, pumping and mips. The design is right. Four gaps would leave the
  complaint unsettled even after a clean run:

## Gap 1: the detectors are blind at night

The detector thresholds are absolute 8-bit levels (`drawup.mjs` `DETECT`: `popMin 12`,
`pumpMin 4`, `pumpJump 12`, `seamMin 5`). The s992 night stills have a mean luminance of 16.6-19.5
(`s992early-88b3e8a1-evidence/webgpu-walk/webgl2.json`, `scene.meanLum`), so a surface that goes
from level 4 to level 11 (dark to light, nearly 3x brighter) is under `popMin` and is never
reported. And the dark end of the output is posterized (see `post-tonemap-bloom-grading.md`,
"Night posterization"): levels 1, 2, 5, 7, 9, 12, 15 and 18 never occur in a night frame, so a
one-level change in the scene is a 2-3 level jump on screen.

**Change:** measure pops in a perceptual space: compare cells by the ratio of their means (or in
log luminance) with a floor, e.g. a pop is |log2((b+2)/(a+2))| >= 0.6 over the same cell count,
and keep the absolute test for day frames. Pin it with a case in `server/test/drawup.test.ts` built
from two night frames (one synthetic 4 -> 11 cell change must be found, sensor noise of +-1 must
not).

## Gap 2: no attribution hooks

`FRAME_STATE` reads `window.__omwLightStats` and `window.__omwShadowStats`, but **no engine
defines them** (`drawup.mjs:175-176` says so; a grep of the engine finds neither). Without them a
pop can be seen but not explained. What the hooks need to expose, per frame, behind TEST_HOOKS:

- `__omwLightStats`: drawables lit this frame; drawables whose candidate list was cut at
  `max lights`; how many cut lists changed membership since last frame (the pop signal); the
  largest candidate count; distinct light-list StateSets (`getLightListStateSet` cache size).
  All inside `LightListCallback::pushLightState` (`components/sceneutil/lightmanager.cpp`).
- `__omwShadowStats`: the shadow camera's light direction and elevation, the shadow frustum's
  width in units, units per shadow texel, the fade start/end in use, and whether the night light is
  the one casting (see `shadows-night-light-and-band.md`).

These are an engine change (a rebake), so they belong to the next engine bake, not this run.

## Gap 3: no attribution passes

The page already has every switch needed to split a finding by cause: `?noshadow=1`
(`enable shadows = false`), `?maxlights=N`, `?gamma=N`, `?pp=0` (post off), `?sunglare=0`,
`?vd=N`. s1280 launches its client with `&tier=` only (`s1280-visual-drawup.mjs:312`).

**Change:** a `DRAWUP_QUERY` env var appended to that launch line, recorded in the result and the
sheet title. Then the settling runs are, on the same bake and places:

| run | query | what it isolates |
|---|---|---|
| A | (none) | the shipped look |
| B | `&noshadow=1` | a finding that vanishes is a shadow (fade, texels, the night light) |
| C | `&maxlights=8` | a finding that grows is the light cut (forces overflow everywhere) |
| D | `&gamma=1` | a finding that shrinks is posterization through the 1.2 gamma |

`DRAWUP_HOURS=night,dusk DRAWUP_PLACES=balmora-street,vivec-canton,seyda-street,isles-fields`
(the town light density and the open fields), `HARNESS_RENDERER=webgl2` (the live renderer) first.

## Gap 4: the place that already shows a problem is not on the route

The s992 night still `webgl2-region-south.png` (cell -2,-7, x=-12551 y=-56900, yaw 180, 23:00)
shows a near-black stair-stepped band across `terrain_rock_bc_18`
(`shadows-night-light-and-band.md`). That pose is not one of s1280's `PLACES`; add it as
`bitter-rock` (exterior, Bitter Coast Region) so runs A/B above settle whether it is a shadow.

## Reading the result

- A finding in A that is gone in B is shadow: read `__omwShadowStats` (once it exists) and the
  hour: the night light is horizontal at 20:00 and 06:00 (`shadows-night-light-and-band.md`), so
  dusk and pre-dawn should have the most.
- A finding that grows in C and sits where `__omwLightStats` shows a changed cut list is the light
  cut: OT3-1071's stable sort and hysteresis.
- A finding that shrinks in D is posterization: the float scene target or the scene-side dither
  (`post-tonemap-bloom-grading.md`).
- Anything left in A, B, C and D alike is fog or the view distance (OT3-986) or a real engine bug.

**Cost:** scenario changes (gap 1, 3, 4): about a day, no rebake, testable in
`server/test/drawup.test.ts`. Hooks (gap 2): half a day of engine work, next bake. Each run: about
an hour per renderer for four places and two hours.
