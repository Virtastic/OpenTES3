# 012: A friend's spell lands unseen: no hit burst, no explosion, no shield glow on a third player's screen

| | |
|---|---|
| Category | multiplayer visuals; combat; magic |
| Severity | medium: a player never sees a friend's spell hit anything, which reads as "the spell did nothing", and a friend under a shield shows no glow |
| Who | everyone playing beside a friend who casts: the caster sees everything, every other player sees the bolt fly and vanish |
| Status | fixed, unbaked: f5728f3ca (branch ot3-fan-sp1063c), the bolt's contact (hit burst, explosion orb, area sound), engine rebake; 450b60157 (branch ot3-fan-sp1063d), the relayed effects' burst and the shields' and burning bodies' glow, engine rebake (client Lua) and peer image (holder Lua, server) |
| Ticket | OT3-1063 (reported by the graphics notes agent, docs/graphics-overhaul/effects-spells-in-depth.md on ot3-fan-gfx1065d, S5) |

## Where

- `openmw/apps/openmw/mwworld/projectilemanager.cpp`: a mirrored magic bolt (OT3-517, `launchCosmeticMagicBolt`)
  that touched something was deleted with nothing played ("a mirrored bolt that touched something vanishes").
- `openmw/apps/openmw/mwmechanics/spelleffects.cpp` (about line 1504, and the MP seam at about 1399): `playEffects`
  is skipped for `Flag_Lua` spells. Every mirrored effect is added from Lua: `MP_ActorEffects` (actors.lua,
  `ACTOR_VISIBLE_EFFECT`) and `MP_AvatarActiveSpells` (global.lua, avatars.lua `VISIBLE_EFFECT`).
- The shields (Shield, Fire Shield, Frost Shield, Lightning Shield) and every damage effect are not in either relayed
  list, so their looping effects never show on anyone but the caster.

## What

In single player, and on the caster's own screen, a bolt without an area that strikes a mudcrab plays the hit burst on
the crab and the hit sound (the explosion orb only where it meets no actor: a wall, the ground, water). A fireball also plays its area orb and area sound. On a
third player's screen the bolt flew, touched the crab, and vanished: nothing was played. The peer applies the spell,
and the crab's health bar drops, but nothing shows what did it. Effects that are relayed (Light, Levitate,
Invisibility, Chameleon and so on) never play their burst on another screen. Their looping glow shows only after the
actor's animation is rebuilt, for example on a cell load. A friend's Shield or Fire Shield never glows on anyone
else's screen.

## How to reproduce

1. Two players, A and B, beside a mudcrab.
2. A casts Fire Bite at it. On A's screen the crab bursts into flame and the hit sound plays.
3. On B's screen the bolt flies to the crab and disappears. The crab's bar drops with no burst and no sound.
4. A casts Shield on themselves. A sees the glow and B sees none.

## Who is affected

Every party with a caster, from the first fight in Seyda Neen onward.

## Root cause

OT3-517 made mirrored bolts strictly cosmetic, so they are never inflicted on an observer's engine, and the hit
visuals live only in the inflict path (`CastSpell::inflict` leads to `explodeSpell` and `playEffects`). The relayed
active spells are added from Lua, and the engine's `Flag_Lua` rule skips `playEffects` for those.

## Fix

Done (f5728f3ca): when a mirrored bolt touches something, `ProjectileManager::showCosmeticBoltHit` plays the visual
half of vanilla's inflict for each Target effect (`mwmp/cosmetichit.hpp`): the hit static and hit sound on an actor it
struck (`playEffects`), the area static at the contact point (area x 2; scale 1 without an area), and, for an area bolt, the area
sound. Nothing is applied: no inflict, no damage, no OnPCHitMe. Host-compiled test: `server/test/cosmetichit.test.ts`.

Mended later (OT3-3669, not run): that first form showed the orb on a struck actor as well when the bolt had no area,
one more than the caster sees.

Done (450b60157), the graphics notes' S5 second half, in client Lua with no engine flag
(`scripts/mp/effectfx.lua`, pure, and puppet.lua's `MP_EffectFx`):
(a) The relays tell the copy what to show. For the effects an add applied (global.lua
`MP_AvatarActiveSpells` on an observer, actors.lua `MP_ActorEffects`) the copy plays a burst: vanilla's `playEffects`
in Lua, so the hit sound (or the school's), and the hit static. A ContinuousVfx static (Levitate's) loops under the
effect's own id, so the engine's `updateContinuousVfx` ends it with the applied effect. A player's burst is skipped
on a join's catch-up, which the server now marks `resync: true` (it was cast before the joiner looked). An NPC's
burst plays only for a spell it cast on itself, because a player's spell on it already burst where it struck (the
caster's seam, an observer's cosmetic bolt).
(b) The ContinuousVfx effects that a copy must never be given (every vanilla one but Levitate: the four shields,
Fire, Shock and Frost Damage, Drain and Damage Health, Poison, Soul Trap) glow without being applied. The copy loops the effect's hit
static under `mpglow:<id>`, which `updateContinuousVfx` leaves alone. A glow book keeps one entry per relayed
instance, so two Fire Shields are two entries. Each remove drops one entry, and an entry whose remove never comes
expires at the record's longest duration plus 2 s. The NPC holder sends `glow` and `self` beside the applied
`effects`, so an older client adds exactly what it always did. A corpse stops glowing, and a body that comes back
into view shows its glows again.

Found on the way: a friend who was out of view when they cast (another cell, OT3-509) showed nothing when they walked
into view, neither the applied effects nor the glows. That is finding 013, fixed by cf0b4af8a.

## Proof

Read from the code (the graphics notes agent's read, checked here at projectilemanager.cpp and spellcasting.cpp
`playEffects` and `explodeSpell`; Flag_Lua at spelleffects.cpp 1398 and 1504; `updateContinuousVfx` at character.cpp,
which drops only loops named after an effect the body is not under). Tests: `server/test/cosmetichit.test.ts`; the
Lua runner's "OT3-1063 finding 012" block (the split, the ttl, the book, the wiring; 3809/0); `avatarstats.test.ts`
(the catch-up is a resync, a live op is not). Unrun until an engine rebake. A scenario should then have B look at
a mudcrab while A's Fire Bite strikes it and check B's frame for the burst, then have A cast Shield and check B's
frame for the sheath.
