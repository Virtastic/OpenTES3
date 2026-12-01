# The rockslide trap's glowing dust and the Sotha Sil steam jets (OT3-1065, pass 40)

**Priority: P3** (RS1-RS3, SJ1-SJ3). Effects and realism track, small items. Next to
`particles-lighting-classes-glow-census.md` (the emissive classes), `smoke-steam-plumes-lit-wind-distance.md` (SM1's
lit smoke), `particles-soft-fade-size-eye.md` (soft particles), `water-ashmire-mud-pools-bubbles.md` (the same
visible-marker-box pattern) and `materials-pbr-lite.md`. Notes only. Measured on the retail masters and BSAs
(read-only) with scratch readers that are not in the repo. No run.

Answers two queue items: "the 4 untextured particle shapes (rockslides, `act_rockslide01`: emission 0.94,
alpha-blended, no texture)" and "the Sotha Sil steam jets (`act_sotha_steam00`, 600 u/s)".

## What the files hold

### The rockslide (`i\act_rockslide01.nif`, ACTI `act_rockslide01`)

- **One placement**, in `Old Mournhold: Abandoned Crypt` (Tribunal), a scripted trap. The unused
  `i\xact_rockslide01.nif` is the same mesh without the animation root.
- **Seven rocks** (`rock01`-`rock07`), 64 triangles each, `tx_natural_cavern_wall20` (512 px DXT3), material
  `cave_rocks` (ambient 0.1, diffuse 1.0). Each falls on its own `NiKeyframeController` over 1.93-3.0 s while the
  `death1` group plays (0-3 s). The idle group is a single frame.
- **Two dust bursts** (`SuperSpray01`, `SuperSpray02`, `NiRotatingParticles`):
  - **They are textured.** The queue's "no texture" is a case mismatch: both texturing properties point to one
    `NiSourceTexture` `tx_smokealpha00A.dds`, which the BSA holds as `tx_smokealpha00a.dds` (64 px DXT3). OpenMW's
    VFS is case-insensitive, so it loads.
  - `SuperSpray01` emits 15/s from 1.67 to 1.87 s (**3 particles**), `SuperSpray02` 15/s from 1.87 to 2.87 s
    (**15 particles**). Life 1.0 s, size 60 units (0.85 m), speed 45-53 units/s, sideways in every direction
    (declination 90 degrees), spinning.
  - Colour keys (`NiParticleColorModifier`): black and transparent at birth, mid grey at half alpha at 0.1 s, **white**
    and transparent at the end.
  - Material: ambient 0.95, diffuse 0.9, **emission 0.94**; alpha-blended (`0x110d`: src-alpha / one-minus-src-alpha,
    no test), lit.

So the collapse is **18 small grey-to-white puffs** that live one second each and spread 50 units. In the crypt's
dark, the emission 0.94 (added after the light, as the census note explains) makes them glow nearly white against
rocks that the same light renders at about 10% (ambient 0.1). The rocks fall; a faint glowing haze appears beside
them and is gone before the last rock lands (the last rock key is at 3.0 s, the last dust dies at 3.87 s, but most of
the dust is born before the impacts at 1.93-3.0 s).

### The Sotha Sil steam jets (`i\act_sotha_steam00.nif`)

- **4 placements**, all in `Sotha Sil, Dome of Serlyn` (`act_sotha_steam00` and `act_sotha_steam10`, 2 each). The
  `xact_` copy is unused. Their scripts (`sothasteam1Script`, `sothasteam2Script`) enable them and play `Idle2` while
  the machine doors `act_sotha_mach_door1`/`2` are in state 1, and disable them otherwise: the steam shows that a
  machine is running. No script damages the player.
- **The jet** (`Blizzard`, `NiAutoNormalParticles`): 30/s for 1 s of each 1.67 s cycle (about 30 per puff,
  `Idle2` group, with `Sound: Steam` at 0.03 s), life 1.67 s with no spread, **size 100**, speed **600 +-120
  units/s** along the emitter's axis (declination 180 degrees: straight down the emitter node's local Z), **no
  gravity, no drag**, `NiParticleGrowFade` grow over the whole life, **fade 0**. Texture `tx_alpha_steam00` (64 px
  DXT3), alpha-blended, lit (emission 0, ambient and diffuse 1).
  - A particle travels **1,000 units (14 m) in a straight line at constant speed**, grows the whole way, and vanishes
    at once at the end. The result is a long straight spear of steam with a hard end, not a jet that slows, spreads and
    dissolves.
- **A visible box.** `Box01` (the keyframed node the emitter hangs from) carries a `NiTriShape` of 12 triangles,
  16 x 14 x 15 units, **untextured, blue material** (0.11, 0.11, 0.69), not hidden, not named as a marker. The loader
  draws it. Whether a player sees it depends on how each placement sits in the vent geometry; it needs one frame per
  placement (as the grotto bubbles' magenta `Box01` does).

These are likely the "untextured particle shapes" the queue meant, together with the grotto bubbles' box: **marker
boxes**, not particles. The particles themselves are all textured.

## What goes wrong for realism

1. **Self-lit dust.** Rock dust is the most matte, light-absorbing thing in a cave: it should be lit by the torch and
   the room, and darken what is behind it. Emission 0.94 makes it a glow.
2. **Too little, too short, too small.** A rockfall of seven boulders raises a cloud metres across that rolls along the
   floor and hangs for several seconds; it starts at each impact, not before it.
3. **Steam as a spear.** A real steam jet is fast at the nozzle and slows within a metre or two (drag on small
   droplets), widens to a cone of about 15-25 degrees, turns from opaque white to clear as it mixes, and rises.
   Constant-speed particles over 14 m read as a beam.
4. **Hard ends.** Both effects end with full-size particles disappearing in one frame (no fade at the end for the
   steam; the dust does fade by its colour key).
5. **Visible marker boxes** (a blue box in Sotha Sil, a magenta one in the grottos) if they sit above the floor.

## Improvements

- **RS1 (P3): lit dust.** In the mesh fix list, set the two dust materials' emission to 0 and their diffuse and
  ambient to the rock's dust colour (sample `tx_natural_cavern_wall20`'s mean: use 0.45, 0.42, 0.38), and replace
  the colour keys' white end with the same grey. The dust then takes the crypt's torchlight like the rocks. With the
  census note's `g` classes this is class 0 (fully lit).
- **RS2 (P3): a cloud at the impacts.** Retime: 3 emission windows matching the rock keys' landing times (1.93,
  2.13, 3.0 s), each 0.3 s at 40/s; life 3.0 s +-0.5; size 120 growing to 400 over the life (`NiParticleGrowFade`
  grow = life); speed 120 sideways with a drag (see SJ2) so the cloud spreads then stops; a small upward force
  (`NiGravity` strength 10, pointing up) so it lifts slowly. Alpha key: 0 at birth, 0.6 at 0.15 s, 0 at the end. About 36 particles alive at the peak.
  Soft particles (the soft-fade note) keep the floor intersection smooth.
- **RS3 (P3): darken behind.** Draw the dust with premultiplied "over" (`ONE, ONE_MINUS_SRC_ALPHA`) so it occludes
  the room, which plain alpha-blend already does once RS1 removes the emission.
- **SJ1 (P3): a cone, not a beam.** Give the emitter a 10-degree declination spread (`declination variation` 0.17 rad)
  and a 10-unit emitter radius, so particles leave in a cone.
- **SJ2 (P3): drag.** Add a velocity decay to the particle operator: `v *= exp(-k dt)` with `k = 3/s` for the steam
  class. The jet then covers about 200 units (600/3) instead of 1,000, most of it in the first half second, and the
  particles hang and drift. Add a small buoyancy (an upward `NiGravity` of 40) so the slowed steam rises.
- **SJ3 (P3): fade the end.** Fade over the last 40% of the life (`fade` = 0.67 s) and grow from 60 to 300 units, so the
  jet widens and dissolves. Optionally light it with SM1's lit-smoke path (half emissive in the dome's light).
- **MB1 (P3, check first): hide the marker boxes.** One frame per placement (4 in the Dome of Serlyn, the grottos per
  the ashmire note). If a box shows, the mesh fix `hide: Box01` (the ashmire note's fix kind) hides the shape and
  keeps the node (the emitter hangs from it).

## Risks

- **Look.** All changes stay in the original textures; the steam keeps its sound and timing. The Dome of Serlyn's
  jets tell the player that a machine door is running; SJ2 shortens the visible jet from 14 m to about 3 m, so check
  in the frame that the jet still reads from the dome's entrance. If not, use `k = 1.5/s` (about 400 units).
- **Multiplayer:** none: client-side visuals. The dust follows the rockslide's animation, so whoever sees the rocks
  fall sees the dust.
- **Browser:** tens of particles; RS2 adds about 30 alive at the peak, once.
- **Licence:** none.

## HOW-TO

1. **Fix kinds.** Reuse the ashmire note's `particles:` and `hide:` kinds in `components/nif/meshfixes.{hpp,cpp}`, and
   add the fields this note needs: `drag` (per second), `declination_variation`, `emitter_radius`, `windows` (a list
   of start/stop times for the emission), `colour_keys`, and `material: {emission, diffuse, ambient}`. They write the
   `NiParticleSystemController`, `NiGravity`, `NiParticleGrowFade` and `NiParticleColorModifier` fields before
   `components/nifosg/nifloader.cpp` reads them.
2. **Drag.** Add a `drag` operator to `components/nifosg/particle.{hpp,cpp}` (beside `GravityAffector`):
   `particle->setVelocity(particle->getVelocity() * std::exp(-mDrag * dt))`, created when the fix sets `drag`. One
   multiply per particle.
3. **Entries.** In `openmw/files/data/meshfixes/meshfixes.yaml`, by retail hash:
   - `meshes/i/act_rockslide01.nif`: RS1 material and colour keys on both sprays; RS2 windows `[1.93, 2.23]`,
     `[2.13, 2.43]`, `[3.0, 3.3]`, rate 40, life 3.0, size 120, grow 3.0, speed 120, drag 2, upward gravity 10.
   - `meshes/i/act_sotha_steam00.nif`: SJ1 declination variation 0.17, radius 10; SJ2 drag 3 (or 1.5), upward gravity 40;
     SJ3 grow from 0.6 to 3.0 of size, fade 0.67; MB1 `hide: Tri Box01` if the frame shows it.
4. **Tests.** `apps/components_tests/nif/testmeshfixes.cpp`: the new fields parse and apply by hash, and are skipped on
   a wrong hash. A unit test of the drag operator: a particle at 600 units/s with `k = 3` travels 200 +-5 units in 3 s.
5. **Prove it** (engine rebake: the yaml is baked into `openmw.data`). Add s1280 poses: the Abandoned Crypt with the
   trap triggered (8 frames from 1.5 to 5.5 s, player torch lit), and the Dome of Serlyn facing a jet (6 frames over
   1.67 s). Read: in the crypt, the dust's mean luminance within 1.5x the rocks' (today it is several times
   brighter), the cloud covering at least 10% of the frame at 3 s; in the dome, the visible jet length under 300 units
   with SJ2 at `k = 3`, no blue pixels at the vent.

**Cost per tier:** negligible on every tier: 4 jets and one trap in the whole game, under 100 particles at once; one
multiply per particle for the drag; no download. Effort: about 1 day once the ashmire note's fix kinds exist, 2 days
without. Each needs an engine rebake.
