# Water ripples, wakes and splashes: one 17 cm ring for every body, slow and heavy below 60 fps, and no splash at all

Area: realism track R4 (water), effects, performance on the low tier, multiplayer. Priority: **P1** (WR1: the ripple
simulation runs two full-screen 1024x1024 passes on every exterior frame, even in Ald'ruhn with no water in view;
WR2: it steps once per frame, so at the 29-37 fps live exteriors run at, rings spread at half speed and last twice
as long), **P2** (WR3: ring size and strength from the body, not one 12-unit ring for a rat, a guar and an arrow;
WR4: your own rings show at your feet; WR5: splashes on entering the water, arrows, footsteps and swim strokes, the
same for friends and NPCs), **P3** (WR6: a foam wake on high; WR7: a wider wake area on high). Researched 2026-12-01
(thirty-first standing agent, pass 34): code on `OpenTES3` (`a9007cb95`), the retail BSAs read with scratch readers
(`gfxad/rs.mjs` in the scratchpad, a copy of the `mesh-cost.mjs` NIF parser), and one existing frame
(`~/opentes3-work/logs/wg-b7c67860-evidence/webgpu-water/webgl2-ripples.png`, s1001's `ripples` view). No timing
exists for the ripple passes yet: the costs below are estimates to be measured. Related: `water-absorption-caustics-
regions.md`, `rain-storm-wet-world-lightning.md` (R4, R5), `underwater-view-diving.md`, `effects-blood-hit-splats.md`
(the spawn path WR5 reuses), `particles-soft-fade-size-eye.md` (SP1), OT3-1147 (shore foam), OT3-1153.

## Today

### Two ripple paths, and the page always takes the shader one

- **Shader water** (`[Water] shader = true` on every tier, `play/index.html:3232`) builds `Ripples`
  (`apps/openmw/mwrender/ripples.{hpp,cpp}`, created in `water.cpp:627`): a pre-render camera that runs a 2D wave
  equation in two ping-pong `RGBA16F` textures of **1024 x 1024 texels at 2.5 world units a texel** (2,560 units,
  about 36 m, centred on the local player and scrolled by whole texels as the player moves). r is the height, g the
  previous height, ba the surface normal the water shader reads.
  - WebGL2 has no compute, so it takes the fragment path: `ripples_blobber.frag` (stamps the emitters) then
    `ripples_simulate.frag` (one wave step: 9 fetches a texel), each a full-screen triangle over all 1,048,576 texels.
  - WebGPU runs the same two steps as compute (`wasm-build/webgpu/wgsl/templates/core/ripples_*.comp.wgsl`; the
    "[gpu] ripples: compute" line s1001 checks).
  - The `ripple00-03.dds` flipbook and `Water_RippleScale`/`Water_MaxNumberRipples` (the vanilla particle rings in
    `ripplesimulation.cpp`) are used only without shader water, so never on our page.
- **The water shader** (`files/shaders/compatibility/water.frag:137-141`) adds the map's normal times
  `distortionLevel = 2.0`, faded by `blendFar = 1 - smoothstep(0.3, 0.4, d)` and `blendClose = smoothstep(0.001,
  0.02, d)`, with `d` the distance from the player in map UV. So rings show **from 51 to 768 units** from the player
  and fade out by **1,024 units (14.6 m)**; inside 51 units (0.73 m) they are hidden.

### Who makes ripples

- **Actors:** every actor added to a scene (`scene.cpp:163`) is an emitter, the local player, NPCs and creatures
  mirrored from the peer, and friends' avatars alike. `RippleSimulation::update` stamps one ring **every frame** at
  the actor's root while its feet are under the water and it is not fully under (`isSubmerged`: the water over 1.11 of
  its height), or while it water-walks.
- **Arrows and bolts from bows:** `projectilemanager.cpp:765` (and `:740` for a friend's cosmetic shot) stamp one ring
  where they hit the water. Magic bolts are made with `canCrossWater = true` (`:391`, `:487`): they pass into the water
  and stamp nothing.
- **Nothing else:** no ring or splash when a body lands in the water (`character.cpp:2319` plays `DefaultLandWater`
  and that is all), on a footstep in the shallows (`FootWaterLeft/Right`, `npc.cpp:1282`), a swim stroke (`Swim
  Left/Right`), or a dropped item.

### Finding 1: one ring size for every body

`RippleSimulation::emitRipple` stamps `particleRippleSizeInUnits = 12` for all of them: a ring 24 units across
(34 cm). `addEmitter(ptr, scale, force)` stores a scale and a force, but the default 1.0 is always used and neither is
read. A rust rat, a mudcrab, the player, a guar (half-length about 70 units, from the blood note's box read) and a
kwama queen (164) leave the same ring, and so does an arrow. The blobber pins the height to -1 on that ring (no
strength), with a small breathing radius (`getTemporalWaveSizeMultiplier`, +/- 12%) that keeps waves coming from a
body standing still.

### Finding 2: the wave speed depends on the frame rate

`RipplesSurface::updateState` counts 60 Hz ticks, but only to decide whether this frame steps at all: it runs **one
step per frame** whenever a tick is due. With `a = 0.28`, a step moves a wave about `sqrt(a) = 0.53` texels, 1.32
units, and the damping (`udamp = vdamp = 0.04`) leaves about 0.98 of the amplitude a step (half in about 34 steps).

| frame rate | wave speed | half-life of a ring |
|---|---|---|
| 60 fps and above (the design) | 79 units/s (1.1 m/s) | 0.57 s |
| 37 fps (live exterior, budget note) | 49 units/s | 0.92 s |
| 29 fps (live Seyda Neen exterior, high tier) | 38 units/s (0.55 m/s) | 1.17 s |

So the players the live log shows in Seyda Neen see rings that crawl outwards at half speed and hang about twice as
long: the slow, heavy "syrup" look of the s1001 frame (`webgl2-ripples.png`: broad rings filling the lower half of the
frame a few seconds after the steps, with no fine detail). Above 60 fps it is right (frames with no tick skip the step).

### Finding 3: the passes run on every exterior frame

The two passes are paused only in menus (`Water::setPaused`) and when the water is hidden (interiors without water).
Exterior cells always have water, so the passes run in Ald'ruhn, on the Red Mountain and in the Ashlands, where no
water is in view and nobody is in any. Per frame: 2 x 1,048,576 texels, 10 fetches a texel in all, about 32 MB of
reads and writes (8 MB a texture), 16 MB of video memory for the pair. **Estimate** (no timer covers it yet):
0.05-0.1 ms on a discrete GPU, **0.3-0.8 ms on the integrated GPUs the low tier targets**, every exterior frame.
The blobber also loops over every stamp of the frame for every texel (up to 100), which is cheap with a few swimmers.

### Finding 4: your own rings are hidden at your feet

`blendClose` hides the ripple normal within 51 units of the player. The ring the player stamps (12 units) is inside
that disc, so looking down while wading (s1001's `ripples` view, first person, pitch 40) shows rings only once they
have spread past 0.7 m, never the water parting round your own legs. Friends and NPCs near you are drawn normally.

### Finding 5: multiplayer

The map is centred on the local player, so a friend's wake is drawn only within 14.6 m of you, and a friend swimming
20 m off leaves none. Each client simulates from the positions it has, so the rings are not identical between two
screens but are consistent with what each sees. No traffic is needed for any improvement below: everything keys on
positions and events every client already has.

## Why it matters for realism

Water is where Morrowind starts (Seyda Neen's docks, the Bitter Coast, the Vivec canals). Real water near a wading
person shows small, fast ripples (0.2-0.5 m/s capillary rings, a V-shaped wake at walking speed) and a splash and
white water when something breaks the surface. Today every body makes the same slow pond rings, and a jump off the
Seyda Neen dock lands in silence on the eye. Vanilla Morrowind had only the ripple flipbook (no splashes), so
splashes are an addition in the realism direction that does not change the look of the world when nothing moves.

## Improvements

### WR1 (P1, a gain on the low tier): sleep when calm, and a smaller map on low

- Track the last stamp time; after **4 s without a stamp** (0.98^240: under 1% of the amplitude left) clear both
  textures once and **skip both passes** until the next stamp. Ald'ruhn, the Ashlands and every exterior away from
  water then cost nothing.
- **Low tier: 512 x 512 at 5 units a texel** stepped at 30 Hz (WR2): the same 2,560-unit area, the same wave speed
  (0.53 texels x 5 units x 30 = 79 units/s), a quarter of the texels at half the rate (1/8 of the work, 4 MB). Rings
  are softer (stamp 2.4 texels across).

### WR2 (P1, free on mid and high): a fixed time step

Step `min(ticks, 2)` times a frame on mid and high (60 Hz), and at 30 Hz on low with the 512 map. At 29-37 fps the
rings then spread at 79 units/s with a 0.57 s half-life, as designed. The second step is one more simulate pass
(about half the cost of a frame's passes today), paid only near water with WR1. `a` must not be raised instead: the
scheme is unstable above `a = 0.5`.

### WR3 (P2, free): size and strength from the body

Stamp radius from the collision box: `r = clamp(0.6 * max(halfExtents.x, halfExtents.y), 6, 60)` units; arrows 4
units. Strength from the speed through the water: `0.35 + 0.65 * clamp(speed / 200, 0, 1)`, so a body standing still
breathes small rings and a running wader pushes a bigger bow wave. Needs the stamp to carry a strength:
`positions` becomes `vec4` (xy, radius, strength) and the blobber mixes towards `-strength` instead of `-1`.

**January, off, `?ripplebody=1` (OT3-1196, branch `ot3-jan-next`, not run):** as above, and no ring thinner than two
texels of the map, so on low nothing under 10 units (a rat and an arrow differ there in strength only). A person's ring
grows from 12 to about 18 units. The speed is read from where a body is from frame to frame, so friends, people and
creatures need no message. The original (and OpenMW's own simple water) has one ring for all, which is why it is off
until pictures were judged: s2009, look `ripplebody` (`ring-stand`, `ring-run`). They show the player alone; a guar
beside a rat, and an arrow, are to be looked at by hand in single player (console: `placeatpc guar 1 200 0`, `placeatpc
rat 1 200 0` in shallow water). No more work for the graphics card on any tier: the same passes over the same rings.

### WR4 (P2, free): your own rings at your feet

Shrink `blendClose` to `smoothstep(0.001, 0.005, d)` (13 units). Check first that this does not show a fixed dimple
under the player (the reason the fade is there): with WR3's breathing strength the dimple moves, which reads as water
round the legs. If it does show, fade in by the stamp's own radius instead of a fixed 51 units.

### WR5 (P2): splashes

A splash is a short particle burst plus a strong ring (WR3's strength 1.0, radius x1.5):

| event | where in the code | size |
|---|---|---|
| a body breaks the surface downwards faster than 150 units/s (a jump, a fall, a levitation ending over water) | `RippleSimulation::update`: keep each emitter's last z; the root crossing the water level between frames, with the speed from the z change | by the box and the speed: 20-80 drops |
| an arrow or thrown weapon hits the water | `projectilemanager.cpp:740`, `:765` | 8 drops, ring 4 units |
| a magic bolt enters the water | `moveMagicBolts`: the bolt's z crossing the water level | 6 drops, ring 6 units, no light |
| a footstep in water deeper than the ankle, a swim stroke | the `FootWaterLeft/Right` and `Swim Left/Right` sound events (`npc.cpp:1282`, `character.cpp` sndgen) | 3-6 drops at the foot or hand bone |

Doing the body crossing in `RippleSimulation::update` covers the player, NPCs and friends' avatars the same way, with
no message: a friend's jump off the dock splashes on your screen from the positions you already have.

The burst: one small NIF built by us (two `NiParticleSystemController` sprays: a crown of 60% of the drops thrown up
and out at 150-300 units/s with gravity, 40% falling back fast; life 0.5-0.9 s; a white droplet texture of our own,
16x16, CC0 from a generated radial gradient), alpha blended and lit by the ambient (`useAmbientLight`), spawned
through `EffectManager::addEffect` as blood is. Soft particles (SP1) keep the drops from cutting into the water plane.
Under water (`isUnderwater` of the camera) a splash spawns bubbles instead or nothing (the diving note).

**Written (OT3-1207, `?bodysplash=1`, off; not compiled, not seen):** bodies, arrows, thrown weapons and bolts, a friend's
the same. Otherwise than above: no NIF and no texture of our own, but the original's raindrop thrown up and its last wading
ring (`ripple03`) left flat on the water as foam; state as the rain's, so no new shader; no extra ring, for each of them
presses one already. One drop system and one foam system for all, 240 and 160 at most, nothing beyond 3,000 units, nothing
where no water plane is drawn. A splash needs 40 units of fall (a stair's step is 34), 160 units a second downwards, and a fall that gathers
speed: who runs down a bank comes down as fast, but evenly. So a creature that dives in at an even speed makes none.
Known limit, for others than the player: a bank that is gentle first and then steep down to the water looks like a fall. By
the reader's sums 9 to 81 of 100 such banks of 30 to 45 degrees splash at a pace of 400 (0 to 37 at 290). His cure (a fall must
go on gathering speed) lost 7 of 175 true falls and is left out; take it up again if a film shows false splashes.
Left out: footsteps and swim strokes (they would splash at every step; the rings show them), and anything under water.
By reading: 0 to 2 draws, at most 800 triangles, no pass, well under 0.05 ms on mid and high; meant for those two.

### WR6 (P3, high only): a foam wake

**Written otherwise (OT3-1215, `?wakefoam=1`, off; not compiled, not seen):** no third channel and no new shader. Every body
that wades or swims faster than 60 units a second leaves patches of the original's own wading ring flat on the water, up to
12 a second, each for 1.4 s, growing to 2.2 times its size, 160 in all with those of the splashes. By reading one draw of at
most 320 triangles on any tier instead of a fetch and a write for every texel of the map (0.05 ms); it reaches 3,000 units,
the ripple map 1,024, so a friend's wake shows where today there is none. Meant for mid and high. The rest of this section
is the older plan.

A third channel: the simulate pass keeps a decaying foam value fed by `|u - u_prev|` above a threshold (a breaking
crest) and by WR5's stamps; `water.frag` whitens towards the shore-foam colour (OT3-1147) where it is set. The map is
`RGBA16F` and fully used, so foam needs a second `R8` target (+1 MB at 1024) or a pack of g into half precision.

### WR7 (P3, high only): a wider wake area

On high, 1024 x 1024 at 3.75 units a texel (3,840 units; rings to 21 m) keeps friends' wakes in view farther off.
Measure first: WR1 to WR3 matter more.

## How-to

1. **WR1 + WR2** (`apps/openmw/mwrender/ripples.{hpp,cpp}`):
   - add `mLastEmitTime`, `mAsleep`; in `emit()` set `mLastEmitTime = now` and wake (clear both textures with one
     `glClear` on their FBOs on the waking frame, or the stale field shows shifted); in `updateState` set
     `state.mPaused = true` when `now - mLastEmitTime > 4.0`;
   - make `sRTTSize`, `sWorldScaleFactor` and the update frequency members set from the tier (a new `[Water]
     ripple map size` setting, `components/settings/categories/water.hpp`; `play/index.html` TIER table: `low` 512,
     else 1024; scale = 2560 / size, rate 30 Hz at 512, else 60 Hz), and pass them to `water.cpp:765-766`'s
     `rippleMapWorldScale` and `rippleMapSize` defines and the blobber/simulate `defineMap`;
   - in `drawImplementation`, run the simulate pass `steps = min(ticks, 2)` times, ping-ponging the two textures (the
     blobber once before them); store `steps` in `State` from `updateState`;
   - WebGPU: the same loop in the compute dispatch (the `wasm-build/webgpu/osg/osg_wgpu_bridge.cpp` path that prints "[gpu] ripples:
     compute"), and the WGSL templates take the size as an override constant.
2. **WR3** (`ripplesimulation.cpp`, `ripples.cpp`, both blobber shaders):
   - `addEmitter` from `scene.cpp:163` passes `scale` from `MWBase::Environment::get().getWorld()`'s physics half
     extents (look the actor up once); `update` passes the speed (`(pos - mLastPos) / dt`);
   - `RipplesSurface::emit(pos, radius, strength)`; `positions` uniform `FLOAT_VEC4`; blobber:
     `color.rg = mix(vec2(-strength), color.rg, displace)`; GLSL `compatibility/ripples_blobber.frag` and
     `core/ripples_blobber.comp`, and the WGSL template.
3. **WR4**: `water.frag:138`, the constant `0.02` to `0.005`, under a define `@rippleNearFade` so it can be A/B'd.
4. **WR5**:
   - add `RippleSimulation::splash(pos, size)` that stamps the strong ring and asks the effect manager for the burst
     (`EffectManager::addEffect(model, textureOverride, pos, scale, ...)`, `effectmanager.hpp:37`), with a cap of 6 bursts alive;
   - the crossing test in `update` (per-emitter `mLastZ`; downward speed over 150 units/s; once per entry, re-armed
     when the root is 20 units above the water);
   - the arrow sites in `projectilemanager.cpp`; the magic-bolt crossing in `moveMagicBolts`;
   - the footstep and stroke events: in `CharacterController::handleTextKey`'s sound path, when the sound id is one
     of the four water sounds, call the splash at the foot or hand bone's world position (`getNode("Bip01 L Foot")`
     etc.);
   - the NIF: write it with the repo's NIF writer used for the mesh fixes, or build the particle system in code as
     `RippleSimulation` builds its own (`osgParticle`, no file at all: simplest); the texture generated at startup
     like `rainsplash` (no download).
5. **WR6, WR7**: after 1-5 are measured.
6. **Tests:**
   - host unit test for the step count (`ticks` 0, 1, 2, 5 at 60 Hz and 30 Hz) and the sleep timer, in a new
     `apps/openmw_tests/mwrender/` (no GL: test the counting function on its own);
   - **s1001** on both renderers: the `ripples` view before and after (rings at the feet with WR4; tighter rings with
     WR2); add a view at about 30 fps (the page has no frame cap: use the harness's CPU cap, or add a test-only cap) to show WR2 holds the
     ring spacing; a view 3 s after a jump off the Seyda Neen dock (WR5) and one with an arrow shot into the bay;
   - **WR1:** a `[telemetry]`-style counter of ripple passes a second (or the WebGPU timestamp query on the two
     dispatches) in Ald'ruhn (expect 0 with WR1) and knee-deep at the Seyda Neen dock (expect 60 or 120 a second);
     `gpuMs` before and after on a low-tier GPU in Ald'ruhn;
   - a two-client run: client B sees a splash when client A jumps into the bay (no new message in the log).

## Cost per tier

| item | low | mid | high | memory | download | rebake |
|---|---|---|---|---|---|---|
| WR1 | **saves** the 0.3-0.8 ms (est.) away from water; near water 1/8 of today's work with the 512 map | saves 0.05-0.1 ms away from water | same | low: -12 MB | 0 | engine |
| WR2 | 0 (30 Hz, one pass) | +1 simulate pass below 60 fps near water only (est. +0.03-0.05 ms) | same | 0 | 0 | engine |
| WR3 | 0 | 0 | 0 | 0 | 0 | engine |
| WR4 | 0 | 0 | 0 | 0 | 0 | engine |
| WR5 | a few dozen particles a splash, capped at 6 bursts: under 0.05 ms | same | same | under 0.1 MB | 0 (built in code) | engine |
| WR6 | off | off | +1 fetch and write a texel, est. +0.05 ms | +1 MB | 0 | engine |
| WR7 | off | off | 0 extra texels (same 1024 map, coarser) | 0 | 0 | engine |

Risks: WR1's wake-up must clear the textures, or a stale field appears shifted by the player's travel; WR2 doubles a
pass on slow machines near water, so it is the low tier's 512/30 Hz map that keeps the cost down there; WR4 may show
a fixed dimple under the player (A/B with the define). WR5 adds effects that vanilla never had: keep them small and
white so the water still reads as Morrowind's (a look call for the maintainer if any doubt). Multiplayer: none of
this sends anything; each client splashes from positions it already has. Licences: all of it is our own code on
GPL-3.0 OpenMW files; MGE XE's dynamic ripples (GPL-2.0-only, `licences-realism-ports.md`) and the Nexus "Impact
Effects" mod (permissions not read: the page refuses automated fetches) are behaviour references only, nothing is
copied. The retail `textures/nvwater/droplet1.dds` exists but the `?nomw` demo has no retail files, so the droplet
texture is generated.
