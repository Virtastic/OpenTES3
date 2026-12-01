# 012: A friend's spell lands unseen: no hit burst, no explosion, no shield glow on a third player's screen

| | |
|---|---|
| Category | multiplayer visuals; combat; magic |
| Severity | medium: a player never sees a friend's spell hit anything, which reads as "the spell did nothing", and a friend under a shield shows no glow |
| Who | everyone playing beside a friend who casts: the caster sees everything, every other player sees the bolt fly and vanish |
| Status | part fixed, unbaked: f5728f3ca (branch ot3-fan-sp1063c), the bolt's contact (hit burst, explosion orb, area sound), engine rebake; the shield and relayed-effect glow are still open |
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

In single player, and on the caster's own screen, a Fire Bite that strikes a mudcrab plays the hit burst on the crab,
the explosion orb at the contact point, and the hit sound. A fireball also plays its area orb and area sound. On a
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
struck (`playEffects`), the area static at the contact point (scale 1, or area x 2), and, for an area bolt, the area
sound. Nothing is applied: no inflict, no damage, no OnPCHitMe. Host-compiled test: `server/test/cosmetichit.test.ts`.

Open (the graphics notes' S5 second half, not done here):
(a) a `vfx = true` option on `activeSpells:add` that sets a new `Flag_LuaVfx` and plays `playEffects` once on the
first add of a relayed spell instance (not on a resync);
(b) a VFX-only relay of the four shields' looping effects (`ContinuousVfx`), played with
`anim.addVfx(..., { loop = true })` and removed with `anim.removeVfx`, with nothing applied, because a shield applied
to an observer's copy would change its armour.

## Proof

Read from the code (the graphics notes agent's read, checked here at projectilemanager.cpp and spellcasting.cpp
`playEffects` and `explodeSpell`). The fix is unrun until an engine rebake. A scenario should then have B look at a
mudcrab while A's Fire Bite strikes it, and check B's frame for the burst.
