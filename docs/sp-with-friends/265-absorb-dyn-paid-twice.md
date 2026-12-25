# 265: Absorb Health/Magicka/Fatigue healed the caster twice

| | |
|---|---|
| Category | magic, sim peer, bars |
| Severity | medium: double heal (and double magicka) per Absorb tick; the doubled gain also ate the restore budget |
| Who | every player casting Absorb Health/Magicka/Fatigue at an NPC, creature or friend |
| Status | fixed, unbaked (OT3-1728): client Lua (engine rebake) |
| Ticket | OT3-1728 (child of OT3-1063); follow-up to finding 264 (OT3-1725) |

## What

The peer applies the player's forwarded Absorb with the player's AVATAR as caster, and the peer's own engine
already moves the points to it (`spelleffects.cpp`, AbsorbHealth: `adjustDynamicStat(caster, Stats::Health, +mag)`).
The avatar's 4 Hz report (MP_SelfStats) sets the owner's bars, so the player healed from the start (finding 264's
"Absorb Health healed only the avatar" was wrong for the dynamic half). Finding 264 additionally added the
peer's `dyn` report on the owner (`identity.applyAbsorb`). That local raise was measured by the bar tracker as a
local gain, claimed as `d` in PlayerStatsDynamic, and the server added it to the avatar again (AvatarRestore `g`,
`avatar.lua` `stat.current + d.g`): every tick paid twice.

## Reproduce

Wounded, cast Absorb Health (10 pts x 5 s) at a mudcrab: the crab loses 50, the player gains ~100 (capped).

## Fix

`identity.applyAbsorb` no longer writes any bar; `dyn` is only mirrored (`absorbDyn`). The Attribute/Skill
level half of 264 is unchanged (the peer's engine puts those on the avatar's modifiers, which the owner never reads).

## Anti-cheat (the open limit of 264)

The only checks on a client bar rise are the restore budget (`playerstate.ts`, 4x base per 10 s, refuses) and
castcheck's unpaid cast (magicka spend only). A rise the PEER reports (SelfStats, AvatarStatsBatch) is judged by
neither. With this fix an Absorb gain never travels as a client claim, so no cause needs registering.

## Proof

`server/test/absorb-dyn-once.test.ts` (fails before: applyAbsorb wrote `.current`). Lua runner 4447/0. Scenario
s1608 (unrun): A's gain within the creature's loss + 3; a cast B reflects heals A nothing.
