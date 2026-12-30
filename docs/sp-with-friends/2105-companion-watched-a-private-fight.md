# 2105: a companion watched while an enemy only its leader has struck the leader

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`tagDuelCompanions`), called from `global.lua`. **Ticket:** OT3-3201.
- **Who:** whoever has a hired or a quest companion and is attacked by an enemy that is theirs alone: an assassin in the night, a script's ambush.
  **Severity:** high.
- **Live:** yes, by reading: 8093645c has the keys of finding 120 and lends them to no companion.

## What

Seen in s1983 on 60271e3a (2026-12-23): a scamp placed by a script struck the player for two minutes, and Calvus stood 70 units away and did nothing. He had
lost his row at a door (finding 2104) but still carried its mark. By reading, one who kept his row would have stood there as well.

An enemy that belongs to one player stands under that player's key (finding 120), so that nobody else meets it. The player's own body carries the key while
such an enemy lives. A companion's copy carries only the key of its version of the place. In the simulator two marked bodies without a common key do not
see, touch or fight each other.

## Fix

A companion with a mark is lent the keys of its own leader's private enemies, as it is lent the key of a duel (finding 976): at once when the leader gets one,
and looked at again every second. It goes when the enemy is gone or the companion leaves. A stranger's companion never gets it, so it neither strikes nor is
struck by your enemy.

What a companion summons gets the key as well (January, the rest of OT3-3201), but only in the simulator: the server is told the summoner's other keys, because it would take the summoned creature for a private enemy.

## Not solved

- A companion without any mark (a creature under a Command spell) meets everybody's private enemies, also a stranger's. That was so before.

## Proof

- The Lua runner, "finding 2105": who gets the key and who does not, with a duel at the same time, beside a stranger with an enemy of their own, when the enemy
  is gone, and what a summon inherits. The checks of the summon's own key are written, not run.
- That two bodies with a common key fight is the engine's rule (`mwmp/phases.hpp`), not tested here. Not played yet: s1983 judges it.
