# Particles: the soft-particle fade, measured on all 679 retail particle systems

Pass 30 (2026-12-01). Notes only. This answers the storms note's open check, "the soft-particle fade on the 400-unit
puffs in Ald'ruhn", and widens it to every particle system in the retail data, because the fade is one shader
applied to all of them. Code read on `OpenTES3`: `files/shaders/lib/particle/soft.glsl` (unchanged since the import
of upstream OpenMW), `compatibility/objects.frag` 261-272, `components/sceneutil/extradata.{hpp,cpp}`
(`setupSoftEffect`, `SoftEffectConfig`), `components/nifosg/nifloader.cpp` 1430 and 1490,
`apps/openmw/mwrender/sky.cpp` 685-760, `play/index.html` 3435-3438 (`soft particles = true`, `?nosoft=1`). Data:
every `NiParticleSystemController` and `NiBSPArrayController` in the three retail BSAs, initial size read from the
controller (scratch reader, not in the repo; it reads 400 for `ashcloud.nif`, as the storms note does). No frame
was taken.

Related: `storms-ash-blight-particles-veils.md` (AS3 near-eye streak fade, AS5 shelter), `effects-spells-in-depth.md`
(S3 soft billboards), `fire-flames-candles-torches.md`, `lava-molten-glow-heat.md` (Akulakhan's chamber),
`rain-storm-wet-world-lightning.md`. Tickets: OT3-1148 (weather particle occlusion), OT3-1070 (shimmer).

## Today (code read)

Every NIF particle system is made soft at load (`nifloader.cpp:1490`, when `soft particles` is on, which the page
sets on every tier). `setupSoftEffect` gives it `particleSize` = the controller's initial size, `particleFade =
false`, depth test `LEQUAL` with no depth write. The fragment shader then multiplies the particle's alpha by

    0.845 * pow(clamp((particleDepth - sceneDepth) / (0.33 * size), 0, 1), 1.3)

(`viewBias` is 1 because `particleFade` is false). So:

1. **Every particle loses 15.5% of its alpha everywhere**, not only near a surface: `shift = 0.845` caps the factor.
   A particle in open air is drawn at 0.845 of the original's opacity. For blends that use source alpha (the
   alpha-blended smoke, steam and ash; additive `SRC_ALPHA, ONE` sparks and flames) that is 15.5% less smoke and
   15.5% less glow than the original, on every tier, with `?nosoft=1` the only way back.
2. **The fade distance is a third of the particle's size**, so it is useless at both ends of the size range:

| initial size (units) | systems | fade distance | what it does |
|---|---|---|---|
| up to 5 | 197 (141 of them the 2.5-unit embers and sparks in `meshes/l/`) | under 1.7 | nothing visible; only the 15.5% loss |
| 5-20 | 212 | 1.7-6.6 | hides the cut where smoke and flames meet a brazier or floor |
| 20-100 | 205 | 6.6-33 | the useful range: torch smoke, spell particles (`meshes/e/` p50 9, p90 30), steam |
| 100-300 | 14 | 33-99 | interior mist and steam (`meshes/i/` p50 200) |
| 300-1,750 | 51 | 99-578 | the weather puffs (400), `blizzard.nif` (500), Akulakhan's chamber (500), `active_blight_large` (750), `active_akhul_steam` (**1,750: a 578-unit fade**) |

   For the largest, the fade is wider than the effect stands above the floor: a steam column rising from a vent
   reaches full opacity only 578 units (8 m) above the surface behind it, so seen against the chamber floor or wall
   most of it is drawn at a fraction of its alpha.
3. **The weather puffs (the open check).** Each storm has six emitters of 400-unit puffs, the inner pair 547 units
   upwind and 116 above the eye, flying downwind at 375 units/s for 2.67 s, so they travel about 1,000 units and pass
   **through** the eye. What the soft fade does to them:
   - against the ground and walls it works as meant: a puff's lower 132 units melt into the street and Ald'ruhn's
     shells instead of cutting a straight line, and under a walkway (AS5) the edge is soft;
   - it does **nothing at the eye**: `particleFade` is false, so a 400-unit quad keeps its full alpha until the near
     plane cuts it. Each inner puff that reaches the player fills the screen at its peak opacity and then vanishes
     in one frame. Each inner emitter keeps 12 alive over a 2.67 s life (about 4.5 a second), spread ±30 degrees,
     so several a second come within reach of the near plane in a storm: a likely source of flicker in Ald'ruhn's
     ashstorms, not yet seen on a frame (test step 5 counts it);
   - the 15.5% loss thins puffs whose texture is already faint (mean alpha 0.077, peak 0.33, from the storms note).

The shader already has the near-eye fade (`fade`: `quickstep(distance / softFalloffDepth)` with a view-angle term;
for a camera-facing quad the angle term is 1). Nothing turns it on for NIF particles: only the newer-format shader
property and a YAML extra-data path set `mFalloff`.

## What upstream and the community do

Upstream OpenMW ships the same `soft.glsl` (the 0.845 shift, size/3, `fade` off for Morrowind NIFs); the setting is off
by default there, so most upstream players never see the loss. MGE XE has no soft particles; its users see hard
intersections and full opacity. Skyrim's soft effect fades with a fixed depth per effect, chosen by the artist,
not by size. Nothing here needs assets or a licence.

## Proposal

Direction: keep the original's smoke, sparks and storm density; keep the soft intersections; stop the pops.

**SP1. No blanket alpha loss (every tier, free, P2).** Set `shift` to 1.0 so a particle away from surfaces is drawn
at the original's opacity. If the 0.845 was meant to compensate for the soft edge reading denser, that compensation
belongs only inside the fade band: `mix(1.0, 0.845, edge)` is not needed, the curve already starts at 0.

**SP2. Fade distance by size with bounds (every tier, free, P2).** `falloff = clamp(0.33 * size, 4.0, 120.0)`.
Sparks and flames get a 4-unit soft edge where they touch a brazier (today none); the 51 large systems keep a fade
no wider than 120 units (1.7 m), so Akulakhan's steam and the blight columns read at their full density above the
first metre and a half. Weather puffs go from 132 to 120: no visible change at the ground.

**SP3. Near-eye fade for the weather systems (every tier, free, P1).** After `recreateShaders(mParticleNode)` in
`sky.cpp`, call `setupSoftEffect` on each weather `ParticleSystem` with `mFalloff = true`, `mFalloffDepth = 450`
(a puff's radius plus the near band), so a puff fades out over its last 450 units instead of popping at the near
plane. The same for `blizzard.nif` (500-unit puffs) and snow. This is the storms note's AS3 rule ("no smears on
the lens") for the puffs, at no cost. The rain streaks of `rain-storm-wet-world-lightning.md` take the same flag.

**SP4. Near-eye fade for big world effects (every tier, free, P3).** The same `mFalloff = true` for NIF particle
systems of size 100 and over (72 systems: interior mist, steam, Akulakhan, Red Mountain blight), with
`mFalloffDepth = size`, so walking through a steam vent fades it instead of filling the screen. Smaller systems
keep `mFalloff = false` (a torch's smoke should stay visible up close).

## How-to

1. **SP1.** `files/shaders/lib/particle/soft.glsl`: `const float shift = 1.0;`. One line. Regenerate the WebGPU
   corpus (`permutations.mjs`), as for every shader change.
2. **SP2.** Same file: `float falloff = clamp(size * falloffMultiplier, 4.0, 120.0);`. Keep the constants as `#define`s
   so a later look call changes them in one place.
3. **SP3.** `apps/openmw/mwrender/sky.cpp`, in the loop over `findPSVisitor.mFoundNodes` (after
   `ps->setUserValue("simpleLighting", true)`): `SceneUtil::setupSoftEffect(*ps, { .mSize =
   ps->getDefaultParticleTemplate().getSizeRange().maximum, .mFalloffDepth = 450.f, .mFalloff = true });` when
   `NifOsg::Loader::getSoftEffectEnabled()`. It must run before `mSceneManager->recreateShaders(mParticleNode)` so
   the uniforms are in place when the program is chosen (the define `@softParticles` is already set by the loader).
4. **SP4.** `components/nifosg/nifloader.cpp:1490`: pass `.mFalloff = size >= 100.f, .mFalloffDepth = std::max(300.f,
   size)`.
5. **Test** (one engine bake; `?nosoft=1` is the A/B):
   - Ald'ruhn in an Ashstorm (`?weather=ashstorm` or the storms note's s1280 pose), 10 s of frames at 10 fps, facing
     upwind: count frames whose mean luma jumps by more than 8 levels against both neighbours (a puff popping at the
     near plane). Today several per second; with SP3 none.
   - The same pose: mean alpha of the puffs in open air (the region above the skyline) should rise by about 18%
     (1 / 0.845) with SP1, which matches the `?nosoft=1` frame there.
   - Akulakhan's Chamber (the lava note's pending frames) and a Red Mountain blight vent: the steam visible against
     the floor at full density above about 120 units.
   - A brazier at night (the fire note's FL1 pose): the flame base soft where it meets the bowl, the flame not dimmer
     than with `?nosoft=1`.
   - No unit test fits the shader; a source check in `server/test/` that `soft.glsl` has no `0.845` would only pin
     the constant, so skip it.

## Cost per tier

| item | low | mid | high |
|---|---|---|---|
| SP1 no blanket loss | free | free | free |
| SP2 bounded fade distance | free | free | free |
| SP3 near-eye fade, weather | free (one `quickstep` a fragment, puffs cut sooner: saves fill) | same | same |
| SP4 near-eye fade, big effects | free | free | free |

All four need an engine rebake (shader and C++) and a WebGPU corpus regeneration; no peer change, no data, no
licence. Do SP1 to SP3 in one bake with the storms note's AS3; SP4 with the lava frames.
