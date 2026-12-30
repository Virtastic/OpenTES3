# Particles and magic effects: draw cost, emitter LOD, WebGPU parity, what friends see

> **Rebuild (pass 328): partly obsolete, step 3.** PE3 (one draw for many systems) falls to the new path. PE1 and PE2 save the simulation on the CPU, which stays: still worth building.

Pass 261 (2026-12-09). Notes only, code read of `OpenTES3` at `f7f02ed66` (hotfix 13 tree); no run, no frame.
Priority: **P2** (PE1 freeze-on-cull, PE2 tier/distance emission scale), **P3** (PE3 batched additive systems,
PE4 tiny-system cull). This note covers what the earlier particle notes left open: **per-emitter CPU and draw cost
and the absence of any particle LOD**. It does not repeat them:

- the soft fade and its 15.5% alpha loss: `archive/particles-soft-fade-size-eye.md` (SP1-SP5; SP5 = OT3-1271 sort skip);
- lighting classes and glow: `archive/particles-lighting-classes-glow-census.md`;
- spell VFX look (hit flash, soft billboards, remote hit, HDR emissive): `archive/effects-spells-in-depth.md` (S2-S8);
- flames: `archive/fire-flames-candles-torches.md` (13,742 flame placements, 83% of lights, 1-8 systems per model);
- smoke and steam: `smoke-steam-plumes-lit-wind-distance.md` (SM1-SM7), steam jets `effects-rockslide-sotha-sil-steam-jets.md`;
- blood: OT3-1202/1220 (live since hotfix 13, s1580).

## Today (code read)

| Step | Code | Cost shape |
|---|---|---|
| One `NifOsg::ParticleSystem` per `NiParticleSystemController`, quota = the NIF's particle count | `components/nifosg/nifloader.cpp:1292-1297` | one drawable per system |
| One `osgParticle::ParticleSystemUpdater` per system, in the **update** traversal | `nifloader.cpp:1510-1512` | simulates every frame whether the system is on screen or not (osgParticle's `freezeOnCull` defaults to false; nothing in the tree sets it: `grep setFreezeOnCull` = 0 hits) |
| Emitter/program callbacks per system | `nifloader.cpp:1465`, `handleParticlePrograms` | CPU per particle per frame |
| Sort: back-to-front per frame unless additive and no depth write | `nifloader.cpp:1488-1505`, `particlesort.hpp` (OT3-1271) | alpha-blended smoke/steam/ash still sorted every frame |
| Draw (GL2): osgParticle immediate-style arrays, rebuilt per frame | `particle.cpp:137-150` | one buffer upload + one draw per system per frame |
| Draw (WebGPU): `buildParticleQuads` on the CPU, `draw.dynamic` | `wasm-build/webgpu/scene_logic.cpp:2008-2080`, `wgpu_scene.cpp:4124, 4194-4211` | a dynamic upload per system per frame, and a **dynamic draw is never recordable** into the reusable bundle (`recordable = !draw.dynamic && ...`), so every particle system breaks the static path |
| Soft fade: on every tier (page `soft particles = true`, `?nosoft=1` off) | `play/index.html:3956-3959`, `nifloader.cpp:1526` | one opaque-depth sample per fragment; depth copy already exists |
| Tier knobs for particles | none (`play/index.html` has `particle point lighting` and `soft particles`, nothing per tier) | low tier simulates and draws exactly what high does |

So the cost is **CPU, per system, per frame**, on both renderers: simulate, sort (if alpha-blended), rebuild the
vertex array, upload, draw. GPU fill is the smaller problem except for the big weather puffs and near-eye steam,
which SP3/OT3-1260 (eye fade) already handles. An interior with braziers and candles (Vivec cantons, temples,
Mournhold) holds dozens of systems; a tiki torch alone is three (sparks, fire, smoke). Every one of them keeps
simulating while behind the player or in another room of the same cell.

Spell VFX (`meshes\e\`, 55 NIFs) are short-lived (about 1 s cast/hit, longer for shields and constant loops) and
are added per actor through `Animation::addEffect` (`animation.cpp:1792`); they are the minority of the steady cost
but the peak in a fight with several casters.

## Multiplayer: whose effects friends see

- A friend's cast, hit and bolt contact draw on your screen since release 6 (OT3-1285, `effects-spells-in-depth.md`
  S5 note at the top). Peer-held NPCs' visible effects reach both clients through `MP_ActorEffects`
  (`effects-s1581-npc-light-root-cause.md`: invisibility passes; the light leg was a scenario measurement fault, a
  retail Target spell, not a replication bug).
- Two copies of one effect fade independently by code read (`effects-s1546-shared-fade-root-cause.md`: controllers
  deep-cloned, per-instance uniform, per-effect time source); s1546's failure is still unexplained but is a fade
  (NiAlphaController) question, not a particle one.
- Ambient emitters (fire, smoke, steam, dust) are not replicated at all and need not be: each client seeds its own.
  That stays true under any LOD below. **Rule for every proposal here: particle LOD is local and cosmetic; it never
  feeds the peer, a scenario's authority checks or anything replicated.** A low-tier friend seeing thinner smoke than
  a high-tier friend is acceptable (the same call as rain density in `sky-weather-tiers-and-shared-sky.md` SW2).

## Proposals

### PE1 (P2, all tiers, CPU): freeze ambient systems while culled

> **Written 24 December 2026 (OT3-1720, branch ot3-january), another way than drafted here; not baked, not played.** A
> system no camera sees is not frozen but stepped five times a second, each step with all of the time since the last, so
> nothing has to be refilled when somebody turns round. The rules are `components/nifosg/particlerest.hpp`. What the draft
> below would have done wrong: a world-space system that was frozen keeps its bound where it was, so a torch carried on
> while nobody looked would never have been seen again; and the refill left out gravity and the other modifiers.
> - Seen = the frustum of any camera that draws particles (picture, reflection), 100 units wide of it. It is asked where
>   the updater stands, in the cull traversal that both renderers share. When nobody asked, the system runs as ever.
> - A long step gives the new particles ages all through the step and places along the emitter's way, removes first what
>   dies in it, and draws size and colour as at its end. Gravity takes one long step instead of many short ones.
> - Not for `meshes/e/` (spells) and blood. Late by at most a fifth of a second in the first picture in which it is
>   seen; the sort order of smoke is one picture old there.
> - Computed: 92 % fewer steps for what is behind you at 60 pictures a second, 75 % at 20. What that is in milliseconds only
>   a run can say: s90 and s2097 (low tier) with and without `&restparticles=0`, in a room with many candles.

**Drafted pass 262 as OT3-1720:** `~/opentes3-work/gfx-diffs-combined/pe1-freeze-offscreen.diff` (a3cb2a73242d, 8 files +102). Split by path at load: a NIF under `meshes/e/` (spell VFX, cast/hit,
`addEffect`) or with `blood` in its path is never frozen; everything else (lights, statics, creatures) gets
`setFreezeOnCull(true)` plus a `ParticleSeenCallback` cull callback. The callback marks the system seen for every
camera that culls it in (main, water reflection, local map, shadow), which also covers WebGPU, where
`drawImplementation` (osgParticle's only `_last_frame` writer) never runs. After a gap of more than 2 frames,
`Emitter::emitParticles` refills for min(gap, particle lifetime) in 15 Hz emit+age steps (modifiers are not stepped:
an accepted approximation). Setting `[Shaders] particle freeze on cull` (default false); the page writes true and
`?pe1=0` turns it off. `git apply --check` passes on 90b65b952; a scratch apply gave syn-hooks ok both ways on particle.cpp/.hpp,
nifloader.cpp, shaders.hpp and renderingmanager.cpp. Not run, no bake. Open question for the proof: whether the WebGPU frame
runs the OSG cull on this drawable (if not, systems would stay frozen there: check `?pe1=0` against the default in s1280).


Set `partsys->setFreezeOnCull(true)` for **ambient** systems (static and light models: flames, smoke, steam, dust),
not for systems under an `addEffect` root (spell VFX, blood: short, gameplay-visible, and s1546/s1580 time them).
osgParticle then skips the update when the drawable was not culled-in the previous frame. The flag is per system,
so the split is at load: `addEffect` and actor parts can clear it after cloning, or the loader can set it only when a
caller-supplied flag says "ambient" (statics, `ESM::Light` models).

- **Cost/win:** zero GPU; removes simulate + sort + upload for every off-screen system. Indoors that is typically
  half or more of the systems (everything behind the camera).
- **Risk:** a system turned back into view resumes from where it froze, so a flame shows its frozen particles for
  the first frames (a candle lives 0.67 s, so about 40 frames to refill; tiki smoke longer). Mitigation: on unfreeze,
  pre-age by at most one particle lifetime (one `update(dt)` step capped at the longest lifetime). Check
  `osgParticle::ParticleSystem::update`'s last-cull-frame test under the web's multi-camera frame (shadow, water
  reflection, local-map RTT also cull): a system seen only by the reflection camera must still count as visible.
- **Needs:** engine rebake (both renderers benefit, no WGSL change). No assets, no licence question.
- **Proof:** s90 draw attribution's effects/particles bucket and update ms before/after in a candle-heavy interior;
  s1580 (blood) and s1546 must be unchanged; s1280 look check.

### PE2 (P2, per tier, CPU): emission scale by tier and distance

Scale each ambient emitter's birth rate (and quota) by a tier factor and a distance band: low 0.5 beyond 2048
units and 0.25 beyond 4096, mid 0.75 beyond 4096, high 1.0. Apply in the emitter callback (the rate is read per
frame), keep particle size and lifetime so a plume keeps its shape and just thins. Page writes one setting per tier
(`TIER.particleScale`), with a `?particles=1` QA override to full.

- **Win:** fewer particles to simulate, sort and upload; on WebGPU a smaller dynamic upload per system.
- **Risk:** look only; thinner far smoke on low. Never applied to spell VFX or blood (same split as PE1).
- **Needs:** engine rebake + page line. Pair it with SM-series distance fades so far plumes do not pop.

### PE3 (P3, both renderers): batch additive, unsorted systems sharing a texture

OT3-1271 already proves which systems are order independent (`isOrderIndependentBlend`). Those that also share
texture and blend state (the many `meshes\l\` ember/spark systems, 2.5-unit, one texture) can be concatenated into
one per-frame dynamic buffer and drawn once. On WebGPU that turns N dynamic draws into one; on GL2 N
`bufferData`+draw pairs into one. This is the general form of `effects-spells-in-depth.md` S6 (batched billboards)
for ambient emitters. Bigger change (a collector at cull time, world-space quads, per-system light list lost: the
lit flame needs `particle point lighting`, so batch only unlit/emissive additive systems).

### PE4 (P3): cull systems below ~1 px

`fire-flames-candles-torches.md` found far candles drawing as 1-2 px specks that crawl. A projected-size test at cull
(bound radius / distance x pixels per radian < 1.5 px on low/mid) skips the draw and, with PE1, the simulation. The
lamp's light and the flame mesh's glow stay; only the particle speck goes. Look-neutral or better (less crawl).

## Not proposed

GPU-simulated particles (compute on WebGPU only would break the visual-parity bar with GL2); new effect meshes or
textures (look calls already exist for VFX texture sharpness, S8).

## Order

PE1 first (cheapest, CPU win on every tier, both renderers, one rebake), measured with s90's attribution; PE2 next
on low only if PE1's numbers leave low over budget; PE4 with PE2; PE3 only if per-system draw count still shows in
the WebGPU frame (`perf-webgpu-s994-far-shore-frame.md` style timing). Nothing here is filed yet; PE1 is a Backlog
ticket candidate linked to OT3-1065 and OT3-1144 (torch particle cost).
