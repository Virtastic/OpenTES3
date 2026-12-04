> Superseded in part (pass 82): S5 is done, not dropped. OT3-1270 (bolt contact) and OT3-1286 (mirrored effects, shield loops) were Cancelled as duplicates of OT3-1285, fixed for OT3-1063 finding 012 and shipped in release 6: f5728f3ca (cosmetic bolt hit, a696185c0) and 450b60157 (effectfx.lua burst once + mpglow loops, c8fc846bc). The engine Flag_LuaVfx how-to in S5 is superseded by the Lua route. The other sections stand.

# Spell effects in depth: what a cast looks like, what it costs, and how to make it read as light

Area: effects. Priority: **P2** (S2 hit flash, S3 soft billboards, S5 the remote hit), **P3** (S4 HDR emissive after
OT3-1110, S6 batched billboards, S7 heat haze, S8 sharper VFX textures). Builds on OT3-1149 (the first look: merge and
a distance cut). Researched 2026-12-01 (third standing agent) from the engine code and a read-only scan of the retail
BSAs (`server/tools/scan-meshes.py`'s walker, run from the scratchpad; no data copied).

## What the data holds (all 55 NIFs under `meshes\e\`)

Block counts, by the type strings in the files (every block in a 4.0.0.2 NIF starts with its type name):

| block | count | what it means |
|---|---|---|
| `NiKeyframeController` | 319 | most shapes are hand-animated (moved, scaled, spun by keys) |
| `NiBillboardNode` | 166 | camera-facing quads: the "sprites" of the effect |
| `NiParticleSystemController` | 115 | real particle emitters (`NiAutoNormalParticles` 138, `NiRotatingParticles` 93) |
| `NiAlphaController` | 54 | fades |
| `NiVisController` | 30 | flicker on/off (lightning) |
| `NiUVController` | 28 | scrolling textures |
| `NiMaterialColorController` | 6 | colour pulses |

The heaviest effect, `cure_hit.nif`, is **44 shapes, 44 `NiKeyframeController`s, 44 `NiBillboardNode`s and 2
textures**: every quad is its own animated billboard. `lightning_area.nif` is 26 shapes with 26 keyframe and 23 vis
controllers; `magic_area_alt.nif` 21 shapes, 21 keyframe, 8 UV controllers; `magic_cast_myst.nif` 20 shapes, 19
keyframe controllers. So the answer to OT3-1149's E1 step 2 is known without a run: **the loader's merge cannot touch
them** (a shape under a controlled node stays its own draw, `components/resource/scenemanager.cpp`
`CanOptimizeCallback`), and "merge the shapes" needs a different technique (S6 below).

Blend states (the `NiAlphaProperty` blocks the walker reached: all of 18 files, the leading blocks of the other 37,
which stop at particle blocks it does not parse): **149 additive** (`SRC_ALPHA, ONE`), 17 ordinary alpha
(`SRC_ALPHA, INV_SRC_ALPHA`), **none alpha-tested**. Textures: 42 distinct, **32 to 128 px** (most 64x64 DXT3);
`vfx_restore_glow02.tga` (128x128 DXT3) ships **without mipmaps** (add it to OT3-1070's list).

## What the engine does with them (code read, both renderers)

- **Fullbright.** `Animation::addEffect` (`apps/openmw/mwrender/animation.cpp:1758`) and `EffectManager::addEffect`
  (`apps/openmw/mwrender/effectmanager.cpp:30`) give the effect a white ambient override
  (`SceneUtil::configureSunAmbientOverride(1,1,1,1)`, "Morrowind has a white ambient light attached to the root VFX
  node"). Right for light-emitting magic; it means an effect never darkens at night and never lights anything.
- **Only bolts carry a light, and a tiny one.** `ProjectileManager::createModel` (`apps/openmw/mwworld/projectilemanager.cpp:283-299`)
  adds a point light with the averaged MGEF colour, **radius 66, linear attenuation 0.1, ambient (1,1,1)**: 1.0 at 10
  units, 0.33 at 30, cut at 66 x 1.75 = 115 units (the light radius multiplier). It lights a wall only when it flies
  within a metre or so. Hits, area bursts and casts have **no light at all**: a Fireball exploding in a dark tomb leaves
  the walls as they were.
- **No soft edges on the quads.** Soft particles are on for the web (`soft particles = true`, `play/index.html`), but
  the loader only marks `NiParticleSystem` nodes soft (`components/nifosg/nifloader.cpp:1490`) and newer-format shader
  properties (`:2335`, `:2840`) or a YAML `shader: soft_effect` extra data (`:212`). The 166 billboard quads of the
  Morrowind effects are not soft, so a hit on someone standing on a floor cuts a hard line where the quads pass through
  the floor or the body.
- **Distortion exists and nothing uses it.** The same YAML extra data takes `shader: distortion: strength`
  (`nifloader.cpp:221`), which puts the shape in render bin 14 "Distortion" (`components/sceneutil/extradata.cpp`);
  the post-processor draws that bin into its own target (`apps/openmw/mwrender/postprocessor.cpp:161-176`), on WebGPU
  too since OT3-963 (`apps/openmw/mwrender/distortion.cpp`). No retail mesh carries the extra data.
- **Other players' spells.** A friend's cast plays its cast static on their puppet (`openmw/files/data/scripts/mp/puppet.lua`
  `MP_CastFx`, `anim.addVfx`), and their bolt flies as a cosmetic copy with its light (OT3-517,
  `combat.lua` `MP_CombatProjectile`). On contact the cosmetic bolt is **deleted with nothing played**
  (`projectilemanager.cpp:747-754`, "a mirrored bolt that touched something vanishes"): the viewer sees the bolt fly
  and vanish, with no hit burst and no area explosion.
- **Settled by code read (2026-12-01, fourth standing agent): the viewer never sees the hit some other way.** The peer
  applies the spell to the NPC (`combat.lua` `MP_CombatSpellHit`, `activeSpells:add`) and relays to observers only
  the effects in `ACTOR_VISIBLE_EFFECT` (`actors.lua:86`: invisibility, chameleon, light, levitate, slowfall,
  waterwalking, paralyze, sanctuary) through `MP_ActorEffects`; another player's buffs reach observers through
  `MP_AvatarActiveSpells` (`global.lua:2104`), filtered to `VISIBLE_EFFECT` (`avatars.lua:942`: invisibility,
  chameleon, light, levitate, slowfall, waterwalking). Both add the spell from Lua, which stamps `Flag_Lua`, and
  `spelleffects.cpp:1504` skips `playEffects` for `Flag_Lua` spells. So on a third player's screen: no hit burst and no
  hit sound for anything; the relayed effects' looping glow (a guard or a friend under Light) only after the actor's
  animation is rebuilt (`World::applyLoopingParticles` on a cell load, `worldimp.cpp:3206`, plays `ContinuousVfx`
  effects); and the shields (Shield, Fire, Frost and Lightning Shield) and every damage effect are not relayed at all,
  so their looping effects never show on anyone else. The caster's own screen does play the hit on the puppet (MP #255,
  `spelleffects.cpp:1396-1401`). S5 below is therefore a real gap on every observer's screen, not a test question.

## Improvements

### S2 (P2): a flash of light where a spell lands

A short point light at the hit or the explosion, in the effect's MGEF colour: radius 256 (a hit) or the area radius
in feet x 22.1 (an area burst, capped at 1024), intensity 1.5 falling to 0 over 0.35 s (ease-out), on the light's own
update callback. At most N alive per client (low 1, mid 2, high 4; the oldest dies first). This is the biggest
realism gain for spells: the burst lights the floor, the walls and the caster's face for a moment. Morrowind's colours
stay (they are the MGEF records'); only the light is new.

**Cost:** CPU: one more light in the per-object light lists for 0.35 s (they are rebuilt per frame for moving lights
anyway); GPU: one more iteration of the shader's light loop on the objects it reaches. Memory and download 0.
**Risk:** a flash can push a lamp out of an object's list where 32 lights already reach it (OT3-1071's cut); keep the
flash's radius small and its life short. Multiplayer none (visual, per client).

### S3 (P2): soft billboard effects

Mark the additive billboard quads of `meshes/e/` soft at load, as particle systems already are. Their intersections
with floors and bodies fade instead of cutting. **Cost:** one depth-texture read per effect fragment (the opaque depth
texture is already bound for particles); nothing when no effect is on screen.

### S4 (P3, after OT3-1110): HDR emissive

In an RGBA8 scene an additive effect clips at 1.0 and reads as a flat sticker. With the RGBA16F scene and the filmic
curve (OT3-1110), multiply the output of `Mask_Effect` geometry by an emissive gain (2.0 to 3.0): effects then sit above
1.0, the curve rolls them off like light, and the bloom (OT3-1107, threshold above 1.0) catches only them, the sun and
the flames. This is how modern games make magic read as light without changing its art.

### S5 (P2): another player's bolt lands on your screen too

When a cosmetic bolt touches something, play the spell's hit static (on an actor it touched) or its area static (when
the spell has an area) at the contact point, plus S2's flash; still no `inflict`, no damage, no `OnPCHitMe`. Visual
only, and it closes a gap any player notices in the first fight beside a friend.

Second half (from the code read above): a mirrored spell must show what it shows on the caster's screen. (a) For the
relayed effects, add a
`vfx = true` option to `activeSpells:add` (`apps/openmw/mwlua/magicbindings.cpp:751`, beside `quiet`) that clears the
`Flag_Lua` skip for `playEffects` only (no other Lua-spell rule changes), and pass it from `MP_ActorEffects` and
`MP_AvatarActiveSpells` for the first add of a spell instance (not on a resync, which would replay the burst). The
relayed effects' burst and sound then play once on every observer, and looping effects (Shield, Fire Shield, Light)
show at once instead of after a cell change. (b) For effects that must not be applied on an observer's copy (the
shields would change its armour; damage would fight the bars), relay a **VFX-only** list: the looping shield effects
(`ContinuousVfx` in their MGEF flags) by effect id with their time left; the observer plays the effect's hit static as
a looping `anim.addVfx(..., { loop = true, vfxId = <effect id> })` and removes it with `anim.removeVfx` when it ends,
with no effect applied. Damage effects stay unrelayed (only the bars move), so their burst on an NPC comes from the
bolt-contact half above.

### S6 (P3): batched billboards (replaces OT3-1149's E3 "merge")

A `SceneUtil::BillboardBatch` built at load for sibling billboard quads that share a texture and a blend state: one
`osg::Geometry` with a dynamic vertex array; each frame the existing keyframe controllers are evaluated on the CPU (as
now) and their transforms applied to 4 vertices per quad, uploaded once. `cure_hit` becomes 2 draws instead of 44.
Only if OT3-1149's E1 live count shows effects matter (one hit > 20 draws or five casters > 100).

### S7 (P3): heat haze for fire

A distortion extra data on the fire hit and area meshes (strength 0.05 to 0.1), through a new mesh-fix-list kind. The
fire spells shimmer the air behind them. **Cost:** the distortion pass only on frames where such a shape is drawn (high
tier only).

**Proven on release 2 (fifth standing agent, 2026-12-01):** s1020 PASSED on the WebGL2 pass of the release-2 proof run
(engine `morrowind:h4a8bd581`, OpenTES3 fb7ea79e, `~/opentes3-work/logs/proof-fb7ea79e-lane2.log`): a white billboard
with `shader: distortion: strength 1` shifted the view behind it by the expected (0.14 W, 0.14 H), signal 0.2052
against 0.2062 expected, nothing changed outside the square (frames `with.png`, `heading-*.png` and `verdict.json` in
`wasm-build/harness-out/s1020/webgl2/` of the pinned sweep worktree). So the bin, its target and
`internal_distortion.omwfx` work on the default renderer; S7 only needs the content. What s1020 does not cover: its
offset texture is a flat white, so the shift is constant. Heat haze needs a moving offset: a small tiling noise
texture (RG around 0.5, 64 px, made by us: no licence question) scrolled by a `NifOsg::UVController`
(`components/nifosg/controller.hpp:269`, what the loader builds for a NIF's `NiUVController`) on the haze shape, and
a strength of 0.05-0.1, not 1. Add the WebGPU pass of s1020 (`HARNESS_RENDERER=both`) to S7's test before it ships.

### S8 (P3): sharper effect textures

The VFX textures are 32-128 px and are drawn large, close to the camera. They are the best first candidates for the
licence-clean upscaling route (OT3-1158): 42 textures, about 0.5 MB at 4x in DXT5.

**Not proposed:** physically simulated fire or smoke (no budget in a browser), and changing the effects' shapes or
colours (that is Morrowind's art).

## How-to

Order: S5 (a visible gap) and S2 (one change in the same place) -> S3 -> S4 after OT3-1110 -> S6/S7/S8 only after
OT3-1149's E1 numbers.

### H1: S2 hit flash

Files: `apps/openmw/mwrender/effectmanager.hpp/.cpp`, `apps/openmw/mwmechanics/spellcasting.cpp`,
`components/settings/categories/video.hpp`, `files/settings-default.cfg`, `play/index.html`.

1. `EffectManager::addFlash(const osg::Vec3f& pos, const osg::Vec4f& colour, float radius, float life)`: builds an
   `osg::Light` exactly as `projectilemanager.cpp:285-299` does (diffuse = colour x 1.5, ambient 0, specular = colour,
   constant 1, linear 0, quadratic 0), wraps it in a `SceneUtil::LightSource` with `setRadius(radius)` and node mask
   `Mask_Lighting`, and adds an update callback that scales the diffuse by `(1 - t/life)^2` and removes the node when
   `t >= life`. Keep a deque; when it holds more than the setting's maximum, remove the oldest.
2. Call it beside the hit static (`spellcasting.cpp` around `:557`, `spawnEffect` for the hit) and the area static
   (`:77-82`), with `effect->getColor()` and the radii above.
3. Setting `SettingValue<int> mWebSpellFlashes{ mIndex, "Video", "web spell flashes" }` beside `mWebSunGlare`
   (`video.hpp:38`), default 0 in `settings-default.cfg` (beside `web sun glare`, `:672`). Page: a `flashes` column in
   the TIER table (`play/index.html:2982`): low 1, mid 2, high 4; `?flashes=N` overrides, 0 is the A/B base.
4. Test: a gtest is not useful (it is a scene effect). The scenario below.

### H2: S5 the remote hit

File: `apps/openmw/mwworld/projectilemanager.cpp`, the cosmetic branch at `:747-754`. Before `mToDelete = true`, when
`!projectile->isActive()`: look up the spell's first effect (`esmStore.get<ESM::Spell>().search(mSpellId)`, as the real
branch below does), and if it has a hit static and `projectile->getTarget()` is an actor with an animation, call
`animation->addEffect(hitModel, "", false, {}, effect->mParticle)`; if the effect has an area, call
`world->spawnEffect(areaModel, ...)` at the hit position with the same scale rule as `spellcasting.cpp:77-82`; then
H1's flash. Nothing else: no `CastSpell`, no `inflict`.

Mirrored effects: in `magicbindings.cpp` read `bool vfx = options.get_or("vfx", false)` and set a new
`ESM::ActiveSpells::Flag_LuaVfx` on the params; in `spelleffects.cpp:1504` (and the MP seam at :1399) play effects when
`!Flag_Lua || Flag_LuaVfx`. Lua: `actors.lua` `MP_ActorEffects` and `global.lua` `MP_AvatarActiveSpells` pass `vfx =
true` on an add whose spell instance this client has not seen (the handlers already track instances:
`av.ownerActive`). The flag is not saved (it matters only on the first application). VFX-only list:
`actors.lua` `effectsDelta`/`visibleActives` and `avatars.lua` gain a `COSMETIC_LOOP` set (the four shields), sent
as `{ id = <effect id>, left = <s> }` beside the relayed spells; the receiving handler keeps a per-actor map of the
loops it plays and calls `anim.addVfx`/`anim.removeVfx` (both already used by `puppet.lua`). Test: a Lua unit case in
`wasm-build/lua-tests` that the handlers pass `vfx` on a first add and not on a repeat; the scenario below adds B
looking at A under Shield (cast by A) and checks the frame for the shield's glow.

### H3: S3 soft billboards

File: `components/nifosg/nifloader.cpp`. In the loader's entry (`Loader::load`, where the file name is known), when
the path starts with `meshes/e/` and `getSoftEffectEnabled()`, run a small visitor after the scene is built: for each
`osg::Geometry` whose state set has blending `SRC_ALPHA, ONE` and is under a billboard node, call
`SceneUtil::setupSoftEffect(*geom->getParent(0), { size = 32, falloff = true, falloffDepth = 0 })`
(`components/sceneutil/extradata.cpp:10`). The shader path is the particles' (`softParticles` define,
`components/shader/shadervisitor.cpp:789-823`), so WebGPU gets it through the same permutation (check
`permutations.mjs` lists `softParticles=1` for the objects program; add it if not). Host gtest in
`wasm-build/nif-hosttest`: load `cure_hit.nif` from `play/mwdata` (skip when absent) and assert every additive geometry
carries the `xSoftEffect` user value.

### H4: S4 emissive gain (after OT3-1110)

`EffectManager::addEffect` and `Animation::addEffect`: `stateset->addUniform(new osg::Uniform("emissiveGain", g))`
on the effect node, with `g` from a `web vfx gain` setting (1.0 = today). In `files/shaders/compatibility/objects.frag`
multiply `gl_FragData[0].rgb` by `emissiveGain` (default uniform 1.0 on the root state set) before fog. WGSL mirror in
the WebGPU objects shader. High tier 2.5, mid 2.0, low 1.0 (low keeps RGBA8).
Put the uniform only where `isMagicVFX` is true and in `Animation::addEffect`: blood also goes through
`EffectManager::addEffect` (`mwMagicVfx = false`) and must keep 1.0 (`effects-blood-hit-splats.md`, BL5).

### H5: S6, S7, S8

- S6: new `components/sceneutil/billboardbatch.hpp/.cpp`; built in `nifloader.cpp` where `NiBillboardNode` children are
  converted, only for siblings with identical texture and blend; gtest on the vertex count and one draw for
  `cure_hit.nif`. Engine rebake.
- S7: a `distortion: <strength>` kind in `components/nif/meshfixes.cpp` (beside `alpha: test`, `:259`) that adds the
  YAML extra data the loader already reads; entries for the fire hit/area meshes (list them from the MGEF records whose
  school is Destruction and whose effect is Fire Damage: their `hitStatic`/`areaStatic` models).
- S8: the 42 textures go through OT3-1158's pipeline first, as its smallest batch.

### Test (one scenario for S2, S3, S5)

A new measurement scenario (next free `s` id; `MEASURE_ON=1`; reuse `_spell.mjs` `prepareCast`/`castAt` and the s990
screenshot helpers): two retail clients at night (`settime:23`) in Seyda Neen's lighthouse cellar or any dark interior
and on the dock. A casts Fireball (area), Frostbite (hit) and Cure Common Disease on Self (`cure_hit`) at B and at a
wall 3 m from B. B captures frames at +0.10, +0.25 and +0.50 s after each impact, `?flashes=0` against the default.
Pass: the wall's mean luminance around the impact rises at +0.10 s and is back to the base by +0.50 s; B sees a hit
burst for A's bolt (S5: `projFlownLast` plus a frame with the burst); the floor line under `cure_hit` is soft (S3:
ssim against `?nosoft=1` differs only in the effect's band). s116 (magic PvP) and s113 (cast costs) stay green.

**Cost per tier:** low: 1 flash, soft billboards on, no gain: under 0.1 ms. Mid: 2 flashes. High: 4 flashes, gain
2.5, heat haze: the distortion pass (about 0.2-0.4 ms at 1080p on an iGPU) only while a fire effect is on screen.
Memory: S8 about 0.5 MB. Download 0 (S8 is served or generated per OT3-1158). **Needs:** engine rebake for every
item; no peer rebuild (the peer draws nothing).
