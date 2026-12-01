# Blood and hit splats: spawned in the air in front of the body, sprayed along a fixed world axis, and unseen by friends

Area: effects, combat feedback, multiplayer. Priority: **P1** (BL1: blood where the body is, not on the collision
box's face, which on long creatures puts it up to 1-2 m out in the air; BL3: friends see the blood of hits they did not
deal), **P2** (BL2: the spray turned toward the attacker; BL4: the Dwemer "metal sparks" glow; BL5: the effect gain of
the spells note's S4 must skip blood), **P3** (BL6: short-lived drops on the ground, a look call). Researched 2026-12-01
(thirtieth standing agent, pass 33): code on `OpenTES3` (`f52dbfdbf`) and the retail ESMs and BSAs (Morrowind,
Tribunal, Bloodmoon), read with scratch readers (`gfxad/` in the scratchpad: a copy of `server/tools/mesh-cost.mjs`'s
NIF parser that keeps the emitter, gravity and bounding-box fields, a DDS decoder and an ESM reader); no frame exists
yet. Related: `particles-soft-fade-size-eye.md` (SP1), `effects-spells-in-depth.md` (S4, S5), OT3-1110 (HDR),
OT3-1149.

## Today

### How a blood effect is made

- **Spawn:** the victim's local combat script (`files/data-mw/scripts/omw/combat/local.lua`, `spawnBloodEffect`)
  picks `Blood_Model_0..2` at random (`BloodSplat.nif`, `BloodSplat2.nif`, `BloodSplat3.nif`), takes the texture from
  the record's blood type (`Blood_Texture_0..2`: `tx_blood`, `tx_blood_white`, `tx_blood_gold`) and sends `SpawnVfx`
  with `mwMagicVfx = false`, `useAmbientLight = false`. `EffectManager::addEffect` (`apps/openmw/mwrender/
  effectmanager.cpp`) puts the model under a `PositionAttitudeTransform` with a **position only, no rotation**, overrides
  every texture, marks it `Mask_Effect`, and removes it when the longest controller ends (0.67-1.0 s).
- **Blood types in the data:** NPCs are all red but one (3,040 records); creatures: 325 red, 43 white (skeletons,
  ancestor ghosts, liches, bonelords, Dwemer ghosts: 143 direct placements), 28 gold "Metal Sparks" (every centurion:
  42 direct placements, more through levelled lists).
- **The models:** two `NiParticleSystemController` sprays each, alpha blended (`NiAlphaProperty` 237: src alpha, one
  minus src alpha), lit, with the colour keys multiplying ambient and diffuse (the default vertex colour mode):

  | model | spray | particles | size | life | speed (units/s) | cone half-angle | material emissive |
  |---|---|---|---|---|---|---|---|
  | BloodSplat | A | 675/s for 0.27 s | 7.5 | 0.18 s | 96-287 | 98 deg, gravity 522 | 0.20 |
  | BloodSplat | B | 120/s for 0.27 s | 10 | 0.33-1.0 s | 20-59 | 110 deg | 0.56 |
  | BloodSplat2 | A | 675/s for 0.27 s | 5.7 | 0.27 s | 62-187 | 82 deg | 0.57 |
  | BloodSplat2 | B | 165/s for 0.33 s | 12.4 | 0.53 s | 11-34 | 116 deg | 0.57 |
  | BloodSplat3 | A, B | 840/s for 0.13-0.2 s | 8.5, 13 | 0.2 s | 115-357 | 65-90 deg, gravity 448 | 0 |

  Every spray's axis is its emitter node's local +Z turned by the node's rotation: **(0, -0.91, -0.41)**, that is
  toward the model's -Y and 24 degrees down. Spray A of BloodSplat starts black and opaque and ends white and clear
  (colour keys 0 / 0.5 / 1, alpha 1 / 0.5 / 0); BloodSplat's spray B goes orange to off-white.
- **The textures:** 64 x 64 DXT3, four mips. Red: alpha-weighted colour (87, 20, 19), mean alpha 5%, peak 136/255, a
  soft blob (alpha 0.47 at the centre ring, 0.07 at 60% of the radius). White (125, 110, 85), 10% coverage. Gold
  (192, 137, 61), 6% coverage, a hot centre (0.83) and nothing beyond 40% of the radius: sparks.

### Finding 1: the blood is spawned on the collision box's face, not on the body

The hit position for a melee blow (`apps/openmw/mwmechanics/combat.cpp`, the `hitPos` block after the target search,
around line 871) is `victimPos + dirToAttacker * halfExtents.y`, then `x += halfExtents.x * 2 * U(-0.25, 0.25)` and
`z += halfExtents.z * 2 * U(0.2, 1.0)`. Three things follow:

- **The plane sits at the box's half-length, whichever side the blow comes from.** For an NPC the box is 29.3 x 28.5 x
  66.5 (`base_anim.nif`'s `Bounding Box`), and the torso skin (`b_n_*_m_skins.nif`) is about 9 units deep from the
  spine: a Monte Carlo over attack bearings puts the spawn point **p10/p50/p90 10/18/26 units in front of the body**
  (14-37 cm) in the air. Creatures are worse, because `halfExtents.y` is the long axis of a long animal and is used as a
  radius in every direction. Side-on, the plane is beyond the box's own side by:

  | creature (placements + levelled-list entries) | half x / y | side-on gap beyond the box |
  |---|---|---|
  | rust rat (275), the most common | 22 / 60 | 38 units |
  | slaughterfish (192) | 35 / 96 | 61 |
  | nix-hound (77) | 34 / 111 | 77 |
  | kagouti (70) | 58 / 111 | 53 |
  | guar (54) | 49 / 120 | 70 (and the box is shifted 40 forward, ignored) |
  | netch bull (50) | 164 / 252 | 88 |
  | kwama queen (32) | 72 / 236 | 164 |

  and the box is already wider than the body. A guar struck on the flank bleeds about a metre beside itself.
- **The sideways jitter is along the world X axis,** not across the line of the blow: a blow from the east or west
  moves the point toward or away from the attacker instead of across the body.
- **The mesh translation is ignored** (guar 40 units, mudcrab 26, draugr 21), so the plane is measured from the
  feet's origin, not the box's centre.

Arrows and bolts use the projectile's contact point, which is on the collision box too (up to about 20 units off an
NPC's body). Whether vanilla Morrowind did the same cannot be read here: OpenMW's own comment calls the plane "a random
point on a plane in front of the target" and says Morrowind "does this elsewhere"; the 2014 commit that added blood
left a TODO to use the hit angle. A vanilla frame settles the look; the gap on long creatures is a defect either way.

### Finding 2: the spray goes along a fixed world axis

Because the effect node has no rotation, every spray points toward world -Y (south) and down, with 65-116 degree
cones, whatever direction the blow came from. Over uniform attack bearings, **49% of the spray (by particle count)
leaves toward the victim instead of out of the wound**; with the model turned so its -Y points at the attacker it is
17% (the cones are wide). BloodSplat's and BloodSplat3's `NiGravity` (planar, force 522 and 448) point along
(0, -0.82, +0.58) and (0, -0.94, +0.35) in the model's frame, and `GravityAffector` uses that frame as world: the
drops are pushed south **and up**, about 13 units over a 0.18 s life. A model turned +90 degrees about X would make
both gravities point down and the sprays forward-and-down, which may be what the artist meant; this needs a vanilla
frame before anything is changed (BL2 turns only about Z).

### Finding 3: in multiplayer you see only the blood of your own blows

`files/data/scripts/mp/puppet.lua` plays blood in two places: `predictHit` (OT3-289, your own blow on an NPC puppet)
and the `MP_Stats` drop handler, which plays it only when the drop follows **your** recent swing
(`lastSwingPos`; "a drop from elsewhere has no position, so no blood"). Player puppets are skipped in `predictHit`
("never PvP"). So on your screen:

| hit | single player | here |
|---|---|---|
| you hit an NPC or creature | blood | blood |
| a friend hits an NPC | blood | **nothing** (sound and flinch only) |
| an NPC or creature hits a friend | blood | **nothing** |
| NPC against NPC (guards on a bandit, a companion's fight) | blood | **nothing** |
| an NPC hits you | none (`spawnBloodEffectsOnPlayer` defaults to false, as upstream) | none |

The peer already computes `hitPos` for every blow its avatars and NPCs land (the same `combat.cpp` path); it is used
for nothing the clients see.

### Finding 4: lighting

- `useAmbientLight = false`, so blood takes the scene's ambient, sun and (`particle point lighting = true`) lamps,
  per vertex with the particle normal fixed at (0.3, 0.3, 0.3) (`components/nifosg/particle.cpp`), unclamped
  (`clamp lighting = false`). Red blood is dark (87, 20, 19), so it rarely clips; the visible effect is that four of the
  six sprays carry emissive 0.20-0.57 and so stay a faint self-lit pink-red in a black tomb (as in the original).
- The gold sparks are lit the same way: in a Dwemer ruin (dark interiors, see the interior notes) they are dim brown
  flecks, blended normally, with 6% coverage. Real sparks are emitters.
- **Conflict with the spells note's S4:** H4 puts `emissiveGain` (2.0-3.0 on mid/high) on every node
  `EffectManager::addEffect` makes. Blood goes through that function (`isMagicVFX = false`), so S4 as written would make
  every wound glow two to three times its texture.
- SP1 (particles note) applies: blood is source-alpha blended, so it is drawn at 84.5% of the original's alpha today.

## Why it matters for realism

Blood is the main confirmation that a blow landed, a few times a second in every fight. A puff that hangs half a metre
off a rat's flank, or that sprays toward the victim, reads as a sprite; one that leaves the body where the weapon met it
and travels away from the blow reads as a wound, with exactly the same particles, textures and look. In multiplayer,
fighting beside a friend is the main thing people do together, and today half of what is on screen bleeds nothing.

## Improvements

### BL1 (P1, free): blood on the body

In `combat.cpp`, measure the plane from the box's centre (add the actor's mesh translation, rotated by its yaw), along
the attack direction use the box's own extent in that direction (the ellipse radius from half x and half y, with the
actor's yaw) times a body factor (0.4 for NPCs, whose box is 3x the torso's depth; 0.7 for creatures), and jitter across
the blow (perpendicular to `dirToActor` in the horizontal plane), not along world X. NPC gap: 18 to about 2 units;
rat side-on: 38 units out to 9 in. Optional refinement on the client: `nearby.asyncCastRenderingRay` from the point
toward the victim's axis at the same height, snapping to the hit surface when it hits the victim (one ray per hit, one
frame late; check that it intersects the posed mesh, not the bind pose). Same rule for arrows: pull the contact point
toward the axis by the same factor.

### BL2 (P2, free): spray out of the wound

Add an optional `rotation` to `world.vfx.spawn` (`apps/openmw/mwlua/animationbindings.cpp`, the `spawn` binding, down
through `World::spawnEffect`, `RenderingManager::spawnEffect` and `EffectManager::addEffect`, which sets
`trans->setAttitude`), and have `spawnBloodEffect(position, fromDir)` pass the yaw that points the model's -Y at the
attacker. Into-the-victim spray: 49% to 17%. A small, clean upstream change (OpenMW has the same gap). Gravity is left as
it is until a vanilla frame says which way it was meant (Finding 2).

### BL3 (P1): friends' and NPCs' blows bleed

The peer sends the hit position with the blow it resolved: one field (`hp` as three int16, the position relative to the
victim in units) on the `MP_Stats` health drop, or a small cosmetic `HitFx { victim, pos }` sent to the clients in the
victim's cell. The client's drop handler uses it when there is no recent local swing, and `predictHit` stays for your
own blows. Player puppets get blood from others' blows too (not from yours alone, so the friend you are fighting beside
bleeds). Bytes: about 8 per landed hit, a few per second in a fight; no new authority.

### BL4 (P2): metal sparks that glow

For blood type 2 only (the texture override is `tx_blood_gold`), set the sprays additive (src alpha, one) with emissive
1 and the diffuse 0, so the sparks are their texture's colour whatever the room's light, as fire is in the fire note's
FL1. On high after OT3-1110 they may take a 1.5x gain into the bloom. Skeletons' white dust stays as it is.

### BL5 (P2, with S4): keep the effect gain off blood

S4's `emissiveGain` goes on `isMagicVFX` effects and on `Animation::addEffect` spell effects only; `spawnBloodEffect`'s
`mwMagicVfx = false` path keeps 1.0 (BL4's sparks take their own gain).

### BL6 (P3, look call, default off): drops on the ground

On a landed hit, cast one ray down from the hit point; where it meets the ground within 150 units, place a small flat
quad (8-16 units, `tx_blood` with a random rotation, depth-offset, alpha blended, lit like the ground) that fades over
20 s; at most 24 alive, oldest replaced. Morrowind never had this; it is the maintainer's call whether it stays
recognisable. Nothing on weapons or clothes.

## How-to

1. **BL1, engine (`apps/openmw/mwmechanics/combat.cpp`, the `hitPos` block):**
   ```
   const osg::Vec3f half = world->getHalfExtents(result);
   const float yaw = result.getRefData().getPosition().rot[2];
   osg::Vec3f centre = resultPos + osg::Quat(-yaw, osg::Vec3f(0,0,1)) * meshTranslation(result); // z from feet
   osg::Vec3f d = actorPos - centre; d.z() = 0; d.normalize();
   // the box's extent along d, in the actor's frame
   osg::Vec3f dl = osg::Quat(yaw, osg::Vec3f(0,0,1)) * d;
   float r = 1.f / std::sqrt(dl.x()*dl.x()/(half.x()*half.x()) + dl.y()*dl.y()/(half.y()*half.y()));
   float k = result.getClass().isNpc() ? 0.4f : 0.7f;
   osg::Vec3f side(-d.y(), d.x(), 0);
   hitPos = centre + d * (r * k) + side * (r * k * 2.f * Misc::Rng::deviate(0.f, 0.25f, prng));
   hitPos.z() = resultPos.z() + half.z() * 2.f * Misc::Rng::deviate(0.6f, 0.4f, prng);
   ```
   `meshTranslation` is the physics actor's `getMeshTranslation()` (add a `World` accessor if none). Projectiles:
   the same pull toward the axis in `MWMechanics::projectileHit` before `onHit`. Engine and peer rebake (the peer runs
   the same code for its avatars).
2. **BL2:** `animationbindings.cpp` `spawn`: read `options.rotation` (an `openmw.util#Transform` or a yaw number);
   thread an `osg::Quat` through `World::spawnEffect` (`worldimp.hpp/.cpp`), `RenderingManager::spawnEffect` and
   `EffectManager::addEffect` (`trans->setAttitude(q)`). In `local.lua`, `spawnBloodEffect(position, attacker)`:
   `yaw = atan2(dx, dy)` of the attacker minus the hit point, rotation `util.transform.rotateZ(yaw + math.pi)` so model -Y
   faces the attacker (check the sign on a frame). `onHit` passes `attack.attacker`; `puppet.lua`'s two calls pass the
   player. The interface doc in `files/data/scripts/omw/combat/interface.lua` gains the optional argument. Engine rebake.
3. **BL3:** server (`server/src/core/combat.ts` and the stats relay) carries `hitPos` from the peer's resolved blow to
   the clients in the cell (quantised, relative to the victim); `puppet.lua`'s drop handler uses `data.hitPos` when
   `recent` is false, for NPC and player puppets alike. Client Lua + server: engine and peer rebake. Test: a Lua runner
   case that a drop with a position spawns blood with no local swing, and one without a position does not; a two-client
   harness check (s-number from the coordinator) that client B logs a `SpawnVfx` with `bloodsplat` when client A hits.
4. **BL4:** in `spawnBloodEffect`, when the blood type is 2, send `options.additive = true` (new, or a separate
   `Blood_Model_Sparks` fallback model made by copying `BloodSplat3.nif` with alpha flags 13 and emissive 1, served
   through the mesh fix list `meshfixes.yaml` as a load-time edit). The fix-list route needs no new Lua option.
5. **BL5:** in H4 of the spells note, put `emissiveGain` only where `isMagicVFX` is true and in
   `Animation::addEffect`; the root default stays 1.0.
6. **BL6:** a client Lua module (`scripts/mp/` or a new `omw` script) that on a landed hit casts
   `nearby.castRay(hit, hit - (0,0,150))` and spawns a decal mesh (a one-quad NIF shipped with the page) through
   `world.vfx.spawn` with `loop = true` and an id, removed after 20 s. Behind a setting, off by default.
7. **Test frames:** `balmora-guard-noon` with a scripted blow from north, east, south and west (BL1/BL2 A/B: the spray's
   centre against the body's silhouette), a rust rat and a guar struck side-on (the gap), a centurion in a Dwemer ruin
   (BL4), and a two-client fight (BL3). Read the effect's bounding box in screen space against the victim's.

## Cost per tier

| item | low | mid | high | download | rebake |
|---|---|---|---|---|---|
| BL1 | 0 | 0 | 0 | 0 | engine + peer |
| BL2 | 0 | 0 | 0 | 0 | engine |
| BL3 | 0 GPU; about 8 bytes per landed hit | same | same | 0 | engine + peer (client Lua, server) |
| BL4 | 0 (fewer, smaller sparks than any torch) | 0 | +1.5x gain after OT3-1110 | 0 (fix-list edit) | engine |
| BL5 | 0 | 0 | 0 | 0 | with S4 |
| BL6 | off | 24 quads at most, under 0.05 ms | same | about 1 KB | engine |

A blood burst is at most a few hundred small particles (capped by each spray's particle array) alive for under a second; more of them on screen (BL3) costs about as much as one more
torch flame per fight, within noise on every tier. Risks: BL1 changes where the peer's on-strike enchantments are
positioned (`applyOnStrikeEnchantment` takes the same point: the spell's hit effect moves onto the body too, which is
better), and BL3 adds a field to a hot message (quantise it, no new message per frame). No licensing questions: the
models and textures are the player's own retail files.
