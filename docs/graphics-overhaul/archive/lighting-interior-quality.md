# Interior light quality: falloff, leaks, the fake interior sun, and what makes a room look real

Area: lighting (interiors). Priority: **P2** (I1 falloff, I2 light leaks, I3 interior actor shadows), **P3** (I4
screen-space indirect light). Builds on OT3-1117 (a lower floor with the tone curve) and OT3-1071 (a stable light
cut). Researched 2026-12-01 (third standing agent) from the engine code and the web settings. No new frames: every
claim below is from code; the how-to says which frames prove it.

## How an interior is lit today (web build)

1. **The cell ambient.** `AMBI` ambient colour, raised to a luminance floor of 0.25 when below it
   (`RenderingManager::configureAmbient`, `apps/openmw/mwrender/renderingmanager.cpp:551-580`; page
   `minimum interior brightness = 0.25`). It lights every face the same, whatever its orientation.
2. **The interior "sun".** The cell's `AMBI` directional colour, from a fixed direction
   `(-1, 45 deg, 45 deg)` ("This is total nonsense but it's what Morrowind uses", `:585-590`). With
   `enable indoor shadows = true` (engine default, the page does not override it, `settings-default.cfg:1095`) and
   `actor shadows = true` (page), **actors cast shadows along that fixed diagonal in every room**, whatever lamps stand
   around them: an NPC beside a brazier casts its shadow toward the brazier as often as away from it.
3. **The lamps.** Each `LIGH` is a point light (`SceneUtil::createLightSource`, `components/sceneutil/lightutil.cpp`):
   - attenuation from the fallback lines in `fsroot/openmw.cfg:10-20` (Morrowind.ini's): **linear only**,
     `a = r / (3 d)` (`LightAttenuation_UseLinear=1`, `LinearValue=3`, `LinearMethod=1`; constant and quadratic off);
   - **no ambient term** (`createLightSource(..., ambient = (0,0,0,1))`): a lamp lights only faces turned to it;
   - specular = the light's colour, but almost every retail material has specular 0 (example: `terrain_rock_bc_18`,
     `NiMaterialProperty` specular 0, read from the BSA), so interiors have no highlights except env-mapped gear;
   - the shader (`files/shaders/lib/light/util.glsl` `calcAttenuation`) multiplies the linear term by a window that
     fades from 75% to 100% of `radius x 1.75` (the light radius multiplier). With `clamp lighting = false` (page), the
     linear term exceeds 1 inside `r/3` and grows without bound toward the lamp: walls next to a sconce burn out to the
     texture's full colour (and beyond, which RGBA8 clips).
4. **Up to 32 lamps per object** (`max lights = 32`), chosen by bounding spheres, **with no occlusion**: a lamp
   lights everything inside its 1.75 r sphere, through walls and floors.

What this gives on screen (s992 `webgl2-interior.png`, Caius' house): warm and readable, but every pool has the same
soft disc edge (the window, not the falloff, ends the light), corners are as bright as the open floor (flat ambient),
and nothing shines.

### The falloff in numbers (attenuation `a` at distance `d`, radius `r`, window included)

| d | today: linear `r/(3d)` | I1 option A: `1/(1 + 3(d/r)^2)` | option B: `1/(1 + 8(d/r)^2)` |
|---|---|---|---|
| r/8 | 2.67 (burns out) | 0.95 | 0.89 |
| r/4 | 1.33 | 0.84 | 0.67 |
| r/2 | 0.67 | 0.57 | 0.33 |
| r | 0.33 | 0.25 | 0.11 |
| 1.5 r | 0.22 x window 0.67 = 0.15 | 0.13 x 0.67 = 0.09 | 0.05 x 0.67 = 0.04 |

Option A is inverse-square with a bulb size (the `1 +` keeps it finite at the lamp): no burn-out at the sconce, a
brighter middle and a tail that is already dim when the window cuts it, so the disc edge disappears. Option B is
darker and moodier (closer to a real candle). Both are expressible **with the existing fallback lines**, no C++:
`UseConstant=1, ConstantValue=1.0, UseLinear=0, UseQuadratic=1, QuadraticMethod=2, QuadraticValue=3 (or 8),
QuadraticRadiusMult=1.0` (`lightutil.cpp:66-90`: `q = value / r^2`). `LightAttenuation_OutQuadInLin=1` would apply the
quadratic outdoors only; we want it everywhere, so leave it 0.

## Improvements

### I1 (P2, after OT3-1110): inverse-square falloff

Option A through the page's fallback layer. Interiors gain the realistic "bright near the flame, gone in the corner"
gradient instead of discs; sconces stop burning out. With RGBA8 and no tone curve the darker tail reads as a darker
game, so it ships **with** the filmic curve (OT3-1110) and the lower floor (OT3-1117). Exteriors' lamps change too
(town nights): judge both.

### I2 (P2): stop lamps lighting through walls

Light leaks are the most visible interior fault without point-light shadows: a lamp in the next room or on the floor
above lights this wall. Proposal: a **load-time visibility test per (static lamp, object)**: when an object's light list
is first built, cast up to 5 rays (to the bound's centre and to 4 points at 0.6 of its radius toward the lamp) from
the lamp against the static collision world; if all are blocked, the lamp is dropped from that object's list. Cached
per pair until the cell unloads; moving lights (a carried torch, bolts, S2 flashes) are never tested. Coarse (per
object, not per pixel), but Morrowind's interiors are built from small kit pieces, so a wall piece in the next room is
usually its own object. Bonus: dropped lamps free slots in the 32-light lists (OT3-1071's popping).

### I3 (P2, a look call): interior actor shadows that make sense

Two options for the maintainer: (a) **shadow direction from the dominant lamp**: when the player is indoors, aim the
shadow camera (not the lighting) along the brightness-weighted average of the light vectors at the player's position
(the 4 strongest lamps reaching them), smoothed over 0.5 s; or (b) **indoor actor shadows off** and contact shadows
under actors from GTAO (OT3-1133). (b) is cheaper and never wrong; (a) keeps a shadow under the feet and points it away
from the fire.

### I4 (P3, high tier): one bounce of light

Screen-space indirect lighting: lamp pools bleed their colour onto the neighbouring surfaces (an orange glow on the
ceiling above a brazier, a warm floor beside a lit wall). wareya's `BadSSIL6.omwfx` is Apache-2.0
(`licences-realism-ports.md`) and is the reference; it needs view normals (pass normals are off on WebGL2: OT3-1140) or
normals reconstructed from depth. Half resolution, 8 samples, temporal accumulation: about 1 ms on a mid desktop GPU.

### Also (already ticketed, the order that matters for interiors)

Generated gloss maps (OT3-1157) are what make interiors shine (wet cave stone, polished wood, metal) under the
lamps; GTAO (OT3-1133) puts the corners and the furniture feet in shade; the floor and curve (OT3-1117, OT3-1110) give
the contrast. I1 to I4 come after those.

**Not proposed:** point-light shadow maps (6 renders per lamp; out of the browser budget, and the earlier notes judged
them not Morrowind's look), light probes or baked GI (nothing in the data to bake from; every client would rebuild).

## How-to

### H1: I1 falloff, page only

1. `play/index.html`: a helper `__omwLightFalloff(text, mode)` beside the night-ambient helper (OT3-1113's how-to),
   called in `Module.onRuntimeInitialized` before `main()`. For `mode = 'quad3'` or `'quad8'` it rewrites the eleven
   `fallback=LightAttenuation_*` lines of `/openmw.cfg` to: `UseConstant,1`, `ConstantValue,1.0`, `UseLinear,0`,
   `UseQuadratic,1`, `QuadraticMethod,2`, `QuadraticValue,3.0` (or `8.0`), `QuadraticRadiusMult,1.0`,
   `OutQuadInLin,0`; every other line byte-identical. `configureLight` reads them once into function statics, so they
   must be in place before the first cell loads (they are: `main()` has not run). Log `[cfg] falloff <mode>`.
2. Key `?falloff=linear|quad3|quad8`; default `linear` (today) until the maintainer picks, then the default moves
   with OT3-1110's curve.
3. Test: `server/test/lightfalloff.test.ts`, the helper lifted with `vm` and run on `fsroot/openmw.cfg` (skip when
   absent): `quad3` changes exactly the attenuation lines, `linear` changes nothing.
4. Frames: s1280 interiors `DRAWUP_PLACES=vivec-waistworks,balmora-mages,arkngthand` with `DRAWUP_QUERY=&falloff=quad3`
   and `&falloff=quad8` against the base, plus s992's `interior` view. Pass: no pixel at 255 on the walls beside the
   sconces (today's burn-out), the far corners within 3 levels of today with the curve on, pools without a visible edge.

**Cost:** 0 on every tier (the same shader, other constants). Needs: page layer only (no rebake), both renderers.

### H2: I2 light-leak test

Files: `components/sceneutil/lightmanager.hpp/.cpp` (`LightListCallback`, where an object's lights are selected),
new `components/sceneutil/lightocclusion.hpp` (an interface `LightOcclusionTest { virtual bool blocked(const
osg::Vec3f& from, const osg::Vec3f& to) = 0; }`), `apps/openmw/mwrender/renderingmanager.cpp` (installs an
implementation that calls `MWPhysics::PhysicsSystem::castRay(from, to, {}, {}, CollisionType_World)`; the physics
system is reachable through `MWBase::Environment::get().getWorld()`).

1. In `LightListCallback`, after the sphere test, for a light whose `LightSource` is static (not under an actor or a
   projectile: a flag set in `SceneUtil::addLight` for references, false for `createLightSource` callers in
   `projectilemanager.cpp` and the S2 flashes) look up `(lightSource, node)` in an `std::unordered_map<std::pair<...>,
   bool>` on the callback; on a miss run the 5 rays and store the result.
2. Clear the map from `Scene::unloadCell` (through `RenderingManager::removeCell`).
3. Setting `[Shaders] light occlusion = false` (engine default), page `true` with `?lightocc=0` for the A/B.
4. Tests: gtest with a mock `LightOcclusionTest` (a lamp behind a wall is dropped; a moving light is never tested;
   the cache answers the second frame); frames: s1280 `vivec-waistworks` and a Vivec canton interior with
   `DRAWUP_QUERY=&lightocc=0` against the default; s1280's draw-up `lights` column (OT3-1105's hook) should fall.

**Cost:** CPU at cell load: rays = lamps x objects they reach (a Vivec canton: about 40 lamps x 300 objects = 12 000
rays at about 1-2 us each in Bullet = 12-24 ms, spread over the first frames); frame cost 0 after that; GPU less
(fewer lights per object). Needs: engine rebake; no peer rebuild.

### H3: I3 interior actor shadows

Option (b) first, because it is one setting: page `'enable indoor shadows = ' + (?indoorshadow ...)`, default false
once GTAO (OT3-1133) is in, and judge the s992 `interior` view and an NPC beside the Balmora Mages Guild fire. Option (a):
`MWRender::RenderingManager` gains `setInteriorShadowDir(osg::Vec3f)` used only by the shadow technique
(`components/sceneutil/mwshadowtechnique.cpp`, the light direction it fits the cascade to); the direction is computed in
`RenderingManager::update` from the player's light list (the 4 strongest by `a x luminance(diffuse)`), lerped at 4/s.
Engine rebake; a look call.

### H4: I4 SSIL

Port `BadSSIL6.omwfx` by the recipe in OT3-1155 (keep wareya's Apache-2.0 header, NOTICE in `THIRD-PARTY-LICENSES.md`),
interiors only (the technique's `uniform bool` from `omw.isInterior`), high tier, half resolution; reconstruct normals
from depth until OT3-1140 passes them. A/B frames as H1. Needs: engine rebake (the omwfx files are baked into
openmw.data) and the WGSL mirror of the post pass for WebGPU.

**Cost per tier (all four together):** low: I1 only (0 ms), I2 (load-time CPU only), indoor shadows off. Mid: the same
plus GTAO. High: plus I4 (about 1 ms at 1080p on a mid GPU, 2-3 ms on an iGPU: keep it off for integrated GPUs, OT3-1134).
