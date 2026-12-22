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

## How-to

Order: H1-H3 are one scenario commit (no rebake) and then one set of runs; H4 rides the next
engine bake. Paths were checked against the tree on 2026-12-01.

### H1 (P0) Attribution runs: `DRAWUP_QUERY` (gap 3)

1. `wasm-build/mp-scenarios/s1280-visual-drawup.mjs`: beside the env reads (`:84-96`) add
   `const QUERY = process.env.DRAWUP_QUERY ?? ''`, refused unless it matches
   `^(&[a-z0-9]+=[A-Za-z0-9.,_-]*)*$` (it goes on the URL unescaped, as look-ab's `SWITCH_FORM`).
   Refuse it as a failure; never drop it silently.
2. The launch line (`:312`) becomes `` ctx.launchClient('drawup', `&tier=${TIER}${QUERY}`, ...) ``.
   Record the query in `manifest.checks.query`, in the `pass ...` log line (`:157`) and in
   `drawupSheet({ notes })` (`drawup.mjs:1003`), so every sheet says which run it is.
3. Test: in `server/test/drawup.test.ts`, extend `s1280 exists ...` (`:325`) to check that the source
   passes `DRAWUP_QUERY` to `launchClient` and refuses `&x=<`. Run it from `server/`:
   `ci/capped.sh 4 -- npx tsx --test test/drawup.test.ts`.

### H2 (P0) The Bitter Coast pose and the flat-light hours (gap 4)

1. `wasm-build/drawup.mjs` `PLACES` (`:98`): add
   `{ name: 'bitter-rock', region: 'Bitter Coast Region', spot: { x: -12551, y: -56900, z: 900 }, yaw: 180, pitch: 2.7, walkYaw: 180, what: 's992 region-south: terrain_rock_bc_17/18, the night band (cell -2,-7)' }`.
   The pose is `webgpu-walk.mjs` `SPOTS.regionWalker` with the `region-south` stop's yaw and pitch.
2. `HOURS` and `HOUR_ORDER` (`:66-67`): add `nightfall: 20` (the night light lies flat) and `late: 1`
   (the light is overhead) after `night`. `drawupPlan` (`:128`) already refuses unknown names.
3. Test: the existing `the places` test (`drawup.test.ts:220`) covers the new place's fields. Extend
   `the plan` (`:194`) with `hours: ['nightfall','late']` and `places: ['bitter-rock']`.

### H3 (P0) Detectors that see night changes (gap 1)

1. `drawup.mjs` `pairTiles` (`:413-490`): beside `md`, sum the previous frame's luminance
   (`P.l[po + x]`) and store the cell mean in a new `out.cellBase` (Float32Array).
2. `DETECT` (`:255`): add `popLog2: 0.6`, `popDarkMax: 48` and `logFloor: 2`.
3. `analyzePairs` pops (`:663` and the ring test at `:683`): replace `t.cellDelta[j] * sign < o.popMin`
   with a helper `popHit(o, base, delta, sign)`. It passes when either:
   - the absolute test holds (`delta * sign >= popMin`), or
   - both means are under `popDarkMax` and `sign * log2((base + delta + floor) / (base + floor)) >= popLog2`.

   The ring excess is computed in the same space.
4. Pumping (`:722-733`): add `globalBase` to each `perPair` record. A frame whose mean is under 48
   swings when `|log2 ratio| >= 0.25`.
5. Tests in `drawup.test.ts`, using the panorama builder (`:48`) with a night base of luminance 4-20:
   - one 64x64 region that goes from 4 to 11 during the turn gives exactly one `pop` at that frame;
   - +-1 noise per pixel on every frame plus a +1 global step gives no finding;
   - the existing day tests stay green (they pin the absolute path).
6. Re-scoring old runs offline needs every frame, so run the night runs with `DRAWUP_KEEP=all`.

### Runs (after H1-H3, on bake-ha3dfd33, no rebake)

Make a sweep worktree at 7cc68555 and cherry-pick the scenario commit onto it. Only `wasm-build/`
and `server/test` change, so the harness's mp-script check still passes.

```
MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 HARNESS_RENDERER=webgl2 SCENARIOS="s1280" \
DRAWUP_PLACES=bitter-rock,balmora-street,vivec-canton,seyda-street,isles-fields \
DRAWUP_HOURS=nightfall,night,late DRAWUP_KEEP=all DRAWUP_QUERY='<run>' \
SRC=<wt> HOST_SRC=<wt> ENGINE_TAG=<engine> PEER_TAG=<peer> LOG=<file> bash ci/jenkins/run-harness.sh
```

| run | `DRAWUP_QUERY` | places to keep (to save hours) |
|---|---|---|
| A | (empty) | all five |
| B | `&noshadow=1` | all five |
| C | `&maxlights=8` | `balmora-street,vivec-canton` |
| D | `&gamma=1` | all, `DRAWUP_HOURS=night` |

- Each run overwrites `wasm-build/harness-out/drawup/`. Copy it to `~/opentes3-work/logs/drawup-<run>-<sha>/`
  after every run.
- Run A again with `HARNESS_RENDERER=webgpu HARNESS_GPU=intel`, but only on an `OMW_WEBGPU=1` bake.
- Each run takes about 1-1.5 h. Read `webgl2-drawup.html` and `webgl2-findings.json` with the
  decision table in "Reading the result".
- At bitter-rock:
  - the band is in A and gone in B: it is a shadow (go to `shadows-night-light-and-band.md` H2/H3);
  - the band moves between `nightfall` and `late`: also a shadow;
  - the band is the same in A and B at every hour: it is geometry or vertex colour (add a mesh
    fix-list entry).
- There is no pass or fail: the result is that each finding is attributed. Do not use `DRAWUP_GATE`
  until the findings have been read.

### H4 (P1) The attribution hooks (gap 2): engine, next bake

- **`__omwLightStats`**:
  - In `openmw/components/sceneutil/lightmanager.cpp` `LightListCallback::pushLightState`
    (`:703-784`), count these in static per-frame counters:
    - lit drawables (non-empty list);
    - cut lists (`mLightList.size() > maxLights` at `:760`);
    - the largest candidate count;
    - cut lists whose membership changed since the last frame. Keep a member hash of the light ids
      in each callback, the same key as `getLightListStateSet` (`:543`).
  - Publish them in `LightManager::update` (`:510`), before `mLightListStateSetCache.clear()`. The
    cache size is the number of distinct light-list StateSets.
  - Publish under `#if defined(__EMSCRIPTEN__) && defined(OMW_TEST_HOOKS)` with
    `EM_ASM({ globalThis.__omwLightStats = {...} })`, the pattern of `objectpaging.cpp:855-863`.
  - `OMW_TEST_HOOKS` reaches components through `configure-openmw.sh:80` (CMAKE_CXX_FLAGS).
- **`__omwShadowStats`**:
  - In `components/sceneutil/mwshadowtechnique.cpp`, take the values that the `OMW_SHADOW_DEBUG`
    lines already compute: `half` and `texel` at `:2041-2048` (BASE) and `:2799-2805` (CROP).
  - Add the light direction from `positionedLight.lightDir`, its elevation, the fade start and
    `mNight`.
  - Publish them the same way, once a frame.
- `drawup.mjs` `FRAME_STATE` (`:184`) already reads both objects. `frames.json` gets them with no
  scenario change.
- Test: extend `drawup.test.ts` `the frame state` (`:244`) with a raw read that carries both objects,
  and check them in `stateDelta`. The release check (`deploy/lib/verify-images.sh`) must still find
  no test hooks in a `TEST_HOOKS=0` build.
- Cost: TEST builds only, so nothing for players. Two EM_ASM calls per frame are under 0.05 ms.
  It needs an engine rebake; the peer is untouched.

## Implementation spec (pass 54, 2026-12-04): what is left is the runs

**Status corrected.** H1-H3 landed in `f2116e11d` (OT3-1106: `drawupQuery`, `bitter-rock`, `nightfall`/`late`,
`popHit` with `popLog2 0.6` / `popDarkMax 48` / `logFloor 2`, the `pumpLog2 0.25` swing) and H4 in `a86687cce`
(OT3-1105: both counters under `OMW_TEST_HOOKS`, with `lit`, `stateSets`, the shadow light's direction,
elevation, widths, fade and `night`; `verify-images.sh` refuses them in a release build). `dcffacbd1` (OT3-1120)
added the black-land and warning-magenta anchor checks. The current TEST engine `morrowind:hbada13b8`
(2026-12-03, head `bada13b86`) carries all of it: its `/srv/e/dfac1442a37f/openmw.js` names `__omwLightStats`.
**s1280 has still never run** (no `drawup` output in `~/opentes3-work/logs` or the `sweep-bada13b8` worktree).
So rank 4 needs no code: it needs the four runs and a read. Both tickets stay Awaiting Bake/Sweep until then.

### The runs (coordinator, on an otherwise quiet machine; one lane)

From the pinned worktree `.claude/worktrees/sweep-bada13b8` (already at `bada13b86`, mwdata hard-linked):

```
MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 HARNESS_RENDERER=webgl2 SCENARIOS=s1280 \
DRAWUP_PLACES=bitter-rock,balmora-street,vivec-canton,seyda-street,isles-fields \
DRAWUP_HOURS=nightfall,night,late DRAWUP_KEEP=all DRAWUP_QUERY='<run>' \
SRC=<wt> HOST_SRC=<wt> ENGINE_TAG=morrowind:hbada13b8 PEER_TAG=<its tier2> LOG=~/opentes3-work/logs/drawup-<run>-bada13b8.log \
bash ci/jenkins/run-harness.sh
```

| run | `DRAWUP_QUERY` | places | about |
|---|---|---|---|
| A | (empty) | all five | 1.5 h |
| B | `&noshadow=1` | all five | 1.5 h |
| C | `&maxlights=8` | `balmora-street,vivec-canton` | 40 min |
| D | `&gamma=1` | all five, `DRAWUP_HOURS=night` | 30 min |

After each: `cp -a wasm-build/harness-out/drawup ~/opentes3-work/logs/drawup-<run>-bada13b8/` (the next run
overwrites it). A then B first; C and D only if A has findings left unexplained by B. WebGPU run A only on an
`OMW_WEBGPU=1` bake (`HARNESS_RENDERER=webgpu HARNESS_GPU=intel`).

### The read (a research pass can do it from the copied directories, no run)

- Per finding in `webgl2-findings.json`: present in A and gone in B = shadow; check `frames.json`'s
  `__omwShadowStats.elev` and `night` at that frame (the night light near the horizon at `nightfall`).
  Grows in C, with `stateDelta` reporting a light cut change at that frame = the light cut (OT3-1071 / OT3-1191).
  Shrinks in D = posterization (OT3-1104 dither, OT3-1110 float target). In all four alike = fog/view distance
  or geometry (bitter-rock: a mesh fix-list entry).
- Output: one table per place and hour (finding, kind, A/B/C/D present, cause, ticket) in this note, and a
  comment on OT3-1032, OT3-1106 and OT3-1105 with the run logs; OT3-1106/1105 move to Merged on the evidence.
- Acceptance for "settled": every A finding has a cause; at most one unexplained, filed as its own ticket.

### Rollback and risks

- Nothing ships to players: s1280 is MEASURE_ON and the hooks are TEST builds only.
- Risk: the 200 ms frame cadence with `DRAWUP_KEEP=all` writes about 2-3 GB per run; check `df` (>=20 GB free,
  `disk-worktree-buildup` memory) and delete the PNGs once the read is written.
- Risk: the `bitter-rock` pose sits on a region border; Clear is forced in both regions by the scenario, but a
  storm left over from boot would void the night frames: read the sky field in `frames.json` first.

**Re-checked at 84a1a3eba (pass 96).** `drawup.mjs` (:175-176, :1003, :2041-2048, :2799-2805), `s1280-visual-drawup.mjs:312`, `lightmanager.cpp`, `mwshadowtechnique.cpp`, `objectpaging.cpp:855-863` and `configure-openmw.sh:80`: no commits since `0df371cdd`, every line holds. Tonight's merges: OT3-1546's ?lightquad=A|B and ?nightlift=1 change exactly what s1280 measures (light falloff, night sky/fog colour); runs A-D must carry no look switch, and a look-switch run is a separate labelled row (`drawupSheet({ notes })`). OT3-1538 can make a ghost or an invisible NPC on the route translucent where it was solid, which moves a dark-to-light reading near that actor: read the run against a bake that has 82dc48752+9f5cc2bc3 on both sides. OT3-1555's engine-watch reload fires only on an engine hash change, which a pinned harness bake never has. OT3-1548/1549: none.
