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
