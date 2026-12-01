# Spell and hit effects: how many draws a cast costs (first look)

Area: particles / effects. Priority: **P2** (measure before acting). First look only (2026-12-01,
second agent); the next agent should take it further.

## What the data holds

A read-only scan of the retail BSAs' `meshes\e\` (the spell, hit and area effect models; 55 NIFs):
on average 2.1 particle controllers (`NiParticleSystemController`/`NiBSPArrayController`) and 4.5
`NiTriShape`s per effect. The heaviest are shape-heavy, not particle-heavy:

| effect | shapes | particle systems |
|---|---|---|
| `cure_hit.nif` | 44 | 0 |
| `lightning_area.nif` | 26 | 0 |
| `magic_area_alt.nif` | 21 | 0 |
| `magic_cast_myst.nif`, `magic_area_conjure.nif` | 20 each | 0 |
| `lightningbolts.nif` | 14 | 4 |
| `magic_cast_ill.nif` | 0 | 10 |
| `magic_hit_frost.nif`, `frost_hit.nif` | 6 | 4 |

So one Cure hit is about 44 extra draws (blended, sorted, animated by controllers) for its lifetime,
on every client that sees it. In a crowd of players casting, effects can add hundreds of blended
draws per frame on top of the actors (`actors-npc-draws-skinning.md`).

## Directions to research

- **Count it live:** the WebGL2 draw counter (OT3-1074) during a s850-style crowd with casting bots.
- **Merge the static shapes of an effect** at load (they share textures and blend state within one
  effect), as the statics atlas does for meshes (OT3-211): `cure_hit`'s 44 shapes are likely a few
  textures.
- **A distance cut for other players' effects** (a cast seen 3000 units away needs no 44-shape
  model). Visual only; every client decides its own.
- **Torches** are covered in `sky-weather-sunglare-particles.md` Improvement 3 (9 draws, 3 particle
  systems per tiki torch, 1457 placed).
- Particles are simulated on the CPU by osgParticle with a per-frame vertex upload
  (`renderer-webgpu-webgl2.md`: WebGPU compute is the long-term route).

**Risk:** multiplayer none (visual). **Needs:** engine rebake for any merge or cut.

## How-to

Order: E1 (measure: host count, then a live count) -> E2 (distance cut, the only change worth doing blind) -> E3
(merge, only if E1 shows mergeable shapes). No WebGPU shader work in any of them.

### E1: count what an effect costs after the loader's merge (no rebake)

1. **Effect -> model map.** The MGEF records in the masters name each effect's cast, bolt, hit and area visuals (STAT
   ids); the STAT gives the NIF. A read-only script in the style of `server/tools/scan-meshes.py` writes
   `effect, kind, nif` (keep the output out of the repo: it is a list of names, but the script lives in the scratchpad
   until it is a tool).
2. **Draws after merge, on the host.** `node server/tools/mesh-cost.mjs --data-dir <Data Files> --json <f>` counts
   draws after `SceneUtil::Optimizer`'s MERGE_GEOMETRY by the loader's rules (a particle or controlled shape, or one
   under a controlled node, stays its own draw). It ranks models that records place; if `meshes/e/` rows are missing,
   add a `--paths meshes/e/` switch that ranks every NIF under a prefix. Read `draws` for the 55 effects: if
   `cure_hit.nif` stays ~44, its shapes are under controllers (`components/resource/scenemanager.cpp`
   `CanOptimizeCallback`: a DYNAMIC node never merges), and E3 is not a quick win.
3. **Live count.** A new measurement scenario (next free `s` id, `MEASURE_ON=1`, s990/s1280 machinery): two retail
   clients face to face at the Seyda Neen start, B booted with `?glcount=1`; A casts a list of retail spells at B with
   the real path (`wasm-build/mp-scenarios/_spell.mjs` `prepareCast`/`castAt`), one spell per heavy model from step 1;
   B reads `window.__glPerFrame` (look-ab.mjs `GL_SAMPLE`, median of 12) before the cast and during the hit, at 2 m and
   at 80 m (~5600 units; a `snapto:` between rounds); then 5 casting bots (`bots/soak.ts --attach`, as s470) for a crowd row.
   Output `wasm-build/harness-out/effects/index.json` {spell, model, distance, glDraws, glDrawsDelta, frame p50/p95}.
   No verdict: E2 is worth it if one hit adds > 20 draws or five casters > 100.

### E2 (P2): a distance cut for effects

Files: `openmw/apps/openmw/mwrender/animation.cpp` `Animation::addEffect` (:1758), `openmw/apps/openmw/mwrender/
effectmanager.cpp` `EffectManager::addEffect` (:30), `openmw/components/nifosg/nifloader.cpp` `handleParticleSystem`
(:1395), new `openmw/components/sceneutil/distancecull.hpp`.

1. `SceneUtil::DistanceCullCallback(float maxDist)`: a node cull callback that skips traversal when
   `cv->getDistanceToViewPoint(node->getBound().center(), true) > maxDist`; 0 = off.
2. Attach it to the effect's transform in both `addEffect`s, never for effects on the local player
   (`mPtr == MWMechanics::getPlayer()`), so your own casts always draw.
3. In `handleParticleSystem` set `partsys->setFreezeOnCull(true)`, so a culled particle system also stops its CPU update
   (osgParticle's own switch; today nothing sets it). This also helps torches (`sky-weather-sunglare-particles.md`
   Improvement 3).
4. Setting `SettingValue<int> mWebEffectDistance{ mIndex, "Video", "web effect distance" }` in
   `components/settings/categories/video.hpp` (beside `mWebSunGlare`, :38) and `web effect distance = 0` in
   `files/settings-default.cfg` (beside `web sun glare`, :672). Page: a `fxDist` column in the TIER table
   (`play/index.html:2982`): low 2048, mid 4096, high 8192; written in `[Video]` as
   `'web effect distance = ' + ((/[?&]fxdist=(\d+)/.exec(location.search)||[])[1] || TIER.fxDist) + '\n'`;
   `?fxdist=0` is the A/B base.
5. Tests: a page pin in `server/test/lookab.test.ts` style (the block run per tier writes the key); the E1 scenario run
   twice (`?fxdist=0` and the default): at 80 m on low and mid (2048/4096 units) `glDrawsDelta` falls to ~0 (high, 8192, keeps it), at 2 m the frames match (ssim
   >= 0.98 between the two boots' hit frames). s116 (magic PvP) and s113 (cast costs) stay green: gameplay is untouched.

Cost: saves draws and particle CPU time beyond the distance; GPU 0; memory 0; download 0. Needs: engine rebake; no peer
rebuild (visual only; the peer never draws effects).

### E3 (P3): merge an effect's shapes

Only if E1's host count shows static (uncontrolled) shapes that still do not merge: then the reason is state (texture
or alpha) and a fix-list `alpha: test` entry (`meshes-fixes-smoothing.md`) may let them merge. Shapes under one
controller with identical keys need a new optimizer pass that merges siblings driven by the same controller; that is
an L-sized engine change (`components/sceneutil/optimizer.cpp`), gtest on the host, s990 `?glcount=1` before/after.
Engine rebake. Not before E1 and E2.
