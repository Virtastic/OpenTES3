> Status (pass 82): OT3-1270 and OT3-1286 were Cancelled as duplicates of OT3-1285, not dropped. The relays they describe exist and shipped in release 6: a mirrored bolt that touches something plays the hit static, sound and area burst (f5728f3ca, ProjectileManager::showCosmeticBoltHit, mwmp/cosmetichit.hpp), and relayed effects play their burst once plus mpglow loops for shields (450b60157, client Lua effectfx.lua, no engine Flag_LuaVfx). So the 'remote-hit relay OS would share' is live, not pending: OS3 (friends see the strike) should build on effectfx.lua / cosmetichit, not on the old tickets. OS1, OS2 and OS4 stand.

# On-strike enchantments: stacked hit bursts, no mark where the blade lands, unseen by friends (OT3-1065, pass 41)

**Priority: P2** (OS1, OS4), **P3** (OS2, OS3). Effects and realism track, next to the archived
`effects-spells-in-depth.md` (S2 hit flash OT3-1246, S5 remote hits OT3-1270 and OT3-1286),
`effects-blood-hit-splats.md` (BL1 OT3-1202, BL3 OT3-1220), `effects-enchant-glow-lit-or-emissive.md` (G1 OT3-1170),
`particles-lighting-classes-glow-census.md` and `fire-flames-candles-torches.md` (FL1 OT3-1188, the particle clamp).
Notes only. Measured on the retail masters and BSAs (read-only) with scratch readers that are not in the repo, and on
the engine and client-Lua code. No run.

Answers the queue's "on-strike enchantment hit effects".

## What the files hold

- **297 of the 616 weapons** (48%) carry a cast-on-strike enchantment (`ENCH` type 1). 241 are melee or bows, 56 are
  thrown weapons, arrows and bolts. 161 of them sit in an NPC's or creature's inventory (328 actor records carry one),
  98 are placed in cells. 70 enchantments have more than one effect; 9 have an area.
- **The effects** (by enchantment effect slot): Fire Damage 63, Poison 58, Shock Damage 57, Frost Damage 53,
  Paralyze 31, Damage Attribute 25, Damage Health 20, then Absorb Attribute, Blind, Soul Trap, drains, disintegrate
  and weaknesses.
- **The hit statics they play** (`MGEF` `HVFX` -> `STAT`), every one with the `ContinuousVfx` flag **off**, so each hit
  plays a new one-shot copy:

| hit static | model | uses | length | shapes (draws) | particle slots |
|---|---|---|---|---|---|
| `vfx_destructhit` | `e\magic_hit_dst.nif` | 149 | 2.0 s | 3 | 49 |
| `vfx_poisonhit` | `e\magic_hit_poison.nif` | 58 | 3.0 s | 7 | 152 |
| `vfx_lightninghit` | `e\lightningbolts.nif` (1,208 triangles) | 57 | 3.0 s | 18 | 160 |
| `vfx_frosthit` | `e\magic_hit_frost.nif` | 53 | 3.0 s | 10 | 65 |
| `vfx_illusionhit` | `e\magic_hit_ill.nif` | 52 | 2.0 s | 2 | 55 |
| `vfx_mysticismhit` | `e\magic_hit_myst.nif` | 16 | 2.0 s | 9 | 261 |
| restoration, soul trap, alteration, shields | | 17 | 2.0 s | 2-14 | up to 180 |

- **Per strike:** 252 weapons play one hit static, 36 play two, 7 three, one four and one six (each effect plays its
  own). All are additive, self-lit under the white-ambient override (`Animation::addEffect`, `useAmbientLight`), so
  they draw at 1.5-3 times their texture until FL1's clamp lands (the census note's spell class).

## What the engine does with them (code read)

1. **The attacker's own screen shows the burst.** A melee blow runs `Npc::hit` / `Creature::hit` on the attacking
   client, which calls `MWMechanics::applyOnStrikeEnchantment` (`apps/openmw/mwmechanics/combat.cpp:56`) with the
   blade's `hitPosition`. `CastSpell::cast` adds the effects as a `Flag_Temporary | Flag_Stackable` active spell
   (`spellcasting.cpp:390`/`:465`). On the client the MP seam turns it into a `MagicHit` for the owner and, since
   MP #255, plays the hit VFX once on the puppet (`spelleffects.cpp:1397-1401`, `playEffects`).
2. **Every strike stacks a new copy.** `playEffects` (`spellcasting.cpp:575-607`) calls `Animation::addEffect` with
   `loop = false`. `addEffect` (`animation.cpp:1758`) dedupes only looping effects on the same bone; a one-shot is
   always added. A player who strikes about once a second with a 2-3 s effect carries **2-3 overlapping copies** on
   the victim, each additive: the destruction spray and the frost flare read up to three times brighter in a fight than
   on the first hit, and a shock weapon puts 36-54 extra draws on one NPC. A fire-frost-shock weapon triples that.
3. **The burst ignores where the blade landed.** For an actor target the hit static is parented to the body root
   (`mInsert`, no bone); `mHitPosition` is used only for area statics (`spellcasting.cpp:77-83`, 9 weapons). So the
   effect is the whole-body vanilla burst, never a mark at the contact point. This is Morrowind's look, and it stays.
   It also means that **BL1 (OT3-1202) moves no on-strike hit static**: its risk line ("the spell's hit effect moves
   onto the body too") holds for the 9 area enchantments only.
4. **S2's hit flash would miss these hits.** OT3-1246's how-to (H1 in the archived spells note) puts the flash
   "beside the hit static, `spellcasting.cpp` around `:557`". That line spawns the **cast** static of a caster that is
   not an actor (a trap or an activator). Hits on actors, touch spells and on-strike enchantments go through
   `playEffects` (`:575`), which has no position. The flash needs a second call site there (OS2).
5. **Friends see nothing.** An observer's copy of the victim gets the effects, if at all, from a relay that adds them
   from Lua (`Flag_Lua`), and `spelleffects.cpp:1505` skips `playEffects` for those (the spells note's code read). So
   the fire, frost and lightning bursts of a friend's enchanted sword never show on anyone else's screen, and the
   victim's health simply drops. This is the melee twin of S5's bolt contact (OT3-1270) and mirrored effects
   (OT3-1286).
6. **The blade shows no discharge.** The weapon's enchant glow (`addEnchantedGlow`, `actoranimation.cpp:405`) runs at
   a constant level; nothing changes when a charge is spent on a strike.

## What goes wrong for realism

1. **Brightness that grows with the fight.** Light from a strike should be the same on the tenth hit as on the first.
   Stacked additive copies wash the victim out to white in a long fight, most visibly in dark interiors.
2. **No contact.** A real blow, and any good game's enchanted blow, marks the point of impact: a spark, a flash of the
   element at the blade, the light on the surroundings for a moment.
3. **A silent party.** In multiplayer, the most common magic in melee (every second weapon) is invisible to the
   other players.

## Improvements

- **OS1 (P2): restart, do not stack, a one-shot of the same effect on the same actor.** In `Animation::addEffect`,
  when a non-looping copy of the same model and effect id is alive and younger than its length, reset its animation
  time to 0 instead of adding a second copy. The burst replays on every hit at the first hit's brightness. Existing
  particles keep their life, so the restart is seamless. Vanilla Morrowind's behaviour on repeated hits is not known
  from the code; if a vanilla capture shows the stacked brightness, this becomes a look call.
- **OS2 (P3): S2's flash at the blade for on-strike hits.** Call OT3-1246's `EffectManager::addFlash` from
  `applyOnStrikeEnchantment` with `hitPosition` and the first effect's MGEF colour (radius 192, life 0.25 s: a blow
  is shorter than a spell landing), and from `playEffects` at the victim's chest height for touch spells. Same per-tier
  cap as S2.
- **OS3 (P3, after G1/OT3-1170): the blade discharges.** On a strike that spends a charge, raise the weapon's glow
  strength to 3x and let it fall back over 0.4 s (the `GlowUpdater` gets a `pulse(duration)`). With G1's glow map the
  pulse is added after lighting, so it reads in the dark.
- **OS4 (P2): show a friend's on-strike burst.** When the peer resolves an avatar's blow that applied an on-strike
  enchantment, put the effect ids that hit into the per-blow event that BL3 (OT3-1220) adds for observers' blood
  (it carries `hitPos`; today observers get no per-blow event). The observer calls `playEffects` on its copy of the victim (with OS1's restart). Belongs with
  OT3-1270 and OT3-1286: one relay for every remote hit.

## Risks

- **Look.** OS1 changes no single burst, only the pile-up. OS2 and OS3 are new light, kept short and in the record's
  own colour. Morrowind stays recognisable: the same models, textures and colours.
- **OS1 restart pops** if a model's emitters start late (frost starts at 0.67 s): the old particles keep flying, so the
  gap is invisible. Check one frame of a frost sword in a fast fight.
- **OS4 bandwidth:** one or two effect ids on BL3's per-blow event; no new message of its own. On a
  crowded fight, observers get bursts at the same rate as the owner (OS1 keeps each actor at one copy per effect).
- **Light cut.** OS2's flash competes for the per-object light list like S2's (OT3-1071): the same cap.
- **Licence:** none. Retail models and textures from the player's own files; the code is ours.

## HOW-TO

1. **OS1, `apps/openmw/mwrender/animation.cpp`, `Animation::addEffect`.** The loop over `visitor.mCallbacks` at the
   top already finds live effects. Add, before it returns or adds:
   ```cpp
   if (!loop && Settings::video().mWebHitVfxRestart)
       for (UpdateVfxCallback* cb : visitor.mCallbacks)
           if (!cb->mFinished && !cb->mParams.mLoop && cb->mParams.mEffectId == effectId
               && cb->mParams.mModelName == model && cb->mParams.mBoneName == bonename)
           { cb->mParams.mAnimTime->resetTime(0.f); return; }
   ```
   `EffectAnimationTime::resetTime` exists. Add `SettingValue<bool> mWebHitVfxRestart{ mIndex, "Video", "web hit vfx
   restart" }` beside `mWebSunGlare` (`components/settings/categories/video.hpp:38`), default true in
   `files/settings-default.cfg`, and `?hitrestart=0` in `play/index.html` for the A/B.
2. **OS2.** After OT3-1246 adds `EffectManager::addFlash`: in `combat.cpp` `applyOnStrikeEnchantment`, after
   `cast.cast(object, false)`, read the enchantment's first harmful effect's `MGEF` colour and call
   `world->getEffectManager()->addFlash(hitPosition, colour, 192.f, 0.25f)` (through a `World` method, as `spawnEffect`
   is). Skip it on the sim peer, which renders nothing: the same `OPENMW_HEADLESS` test as `isHeadless()` in
   `spelleffects.cpp:75` (move it to a shared header). In `playEffects`, for touch spells on an actor, the same call at the victim's position
   plus 0.7 x its half-height.
3. **OS3.** `components/sceneutil/util.cpp` `GlowUpdater`: add `void pulse(float strength, float duration)` that scales
   the glow colour uniform and decays it in `apply`. `ActorAnimation` keeps `mGlowUpdater`; call
   `mGlowUpdater->pulse(3.f, 0.4f)` from `applyOnStrikeEnchantment` through the attacker's animation when the
   enchantment applied (`return true`).
4. **OS4.** Server: the peer's blow resolution (`server/src/core/combat.ts`, where BL3 puts `hitPos`) adds
   `onStrike: [effectId...]` when the attacker's weapon has a `WhenStrikes` enchantment and its charge was spent (the
   peer's `applyOnStrikeEnchantment` returned true; log it from `npc.cpp`/`creature.cpp` beside the `[mp] avatar
   blow` line). Client: in `openmw/files/data/scripts/mp/combat.lua`, BL3's observer handler (the one that spawns the
   blood at `hitPos`) also calls a new `animation.playHitEffect(actor, effectId)` binding (`apps/openmw/mwlua/animationbindings.cpp`,
   wrapping `MWMechanics::playEffects(target, *mgef, true)`). Unit test the server field in `server/test/` beside the
   combat-relay tests, and the Lua side in `wasm-build/lua-tests/`.
5. **Prove it** (engine rebake for OS1-OS3, plus a peer build for OS4). A scenario that equips a fire-on-strike sword
   (for example `iron flameblade`, one of the 63 Fire Damage weapons, added to the inventory by the scenario) and strikes
   a mudcrab 8 times in 8 s in an interior: frames at the 1st and 8th hit, `?hitrestart=0` against 1 on the same bake.
   Read the burst's peak luma (equal with OS1, rising without) and the draw count from the stats hook. For OS4 a
   two-client scenario: client B's frame shows the burst on the crab when A strikes.

**Cost per tier**

| tier | what | GPU | CPU and memory |
|---|---|---|---|
| low | OS1, OS4 (OS2 cap 1) | lower in a fight: one copy per effect per actor instead of 2-3 (a shock blade: 18 draws instead of 36-54) | none; OS4: a few bytes a hit |
| mid | OS1, OS4, OS2 (cap 2), OS3 | the flash: one more light on the objects it reaches for 0.25 s | none |
| high | the same (OS2 cap 4) | the same | none |

Effort: OS1 half a day with a gtest of the callback logic; OS2 half a day on top of OT3-1246; OS3 one day after G1;
OS4 2-3 days with BL3. OS1-OS3 need an engine rebake, OS4 a peer build too.
