# 069: A party that killed a story NPC in a private fight could not loot the body: every open was refused "not here in the story you are in"

| | |
|---|---|
| Category | per-character world, parties, loot, combat (forks) |
| Severity | medium: vanilla's "loot whoever you kill" fails for every protected or quest NPC killed outside its story; the body lies there and refuses every open |
| Who | any player or party that kills an NPC whose fight forks (OT3-269 / OT3-644: a story actor, or a quest actor in a phased cell) and that carries no quest item |
| Status | OPEN (pass 29 live log read; proposed fix below, not implemented) |
| Ticket | OT3-1063 (pass 29, queue item 3) |

## Where

- `server/src/core/questloot.ts` `onDead`: `if (items.length === 0) return;` comes before OT3-758's `hideBody`. A fork
  corpse with quest items is paid and hidden. A fork corpse without them keeps lying there (OT3-269), and
  `test/questloot.test.ts` pins that ("a body with no quest loot keeps OT3-269's lying corpse").
- `server/src/core/worldstate.ts` ContainerOpen (around line 5678) and ContainerOpRequest (around line 6215):
  `phaseRefused` refuses the killers' open, because their `dead` fact puts the ref out of their phase. `sharedCorpseOf`
  (OT3-785) excuses only a shared death that has a base death row, never a fork's.
- DECISIONS-V2 OT3-644: "a fork is private: the copy, its death, its corpse and the consequences belong to the attacker".

## What happened (live, release 6/7, `docker logs --since 3h opentes3-mp`, read-only)

Three players in a party (Kotakemba, PeraLozac, Vibe) in "Seyda Neen, Lighthouse":

- 17:59:55: their fight with Thavere Vedrano forks (`phase.fork`, members 3); the peer stands up the variant.
- 18:04:28: the variant dies (`phase.fork_killed`, `phase.variant_death` witnesses 3). It is torn down and retired
  (`phase_empty`, `dead`).
- 18:04:32 to 18:04:45: 19 `phase.refused` lines, `ContainerOpen` / `ContainerOpRequest` on c:129174:1, reason
  `absent_in_phase`, from all three players. Each saw the body and tried to loot it again and again.

## How to reproduce

1. Two players in a party attack a protected or quest NPC with no quest item (Thavere Vedrano; a fork admits it).
2. Kill it.
3. Activate the body: the window does not open, and every take is refused.

## Root cause

A fork's copy and its inventory live only on the peer, and the variant is torn down at death. The killers' `dead` fact
makes the original ref absent from their phase, and the original still stands, alive and carrying its inventory, for
everyone else. So the server has no container it could give the killers. OT3-758 handled this for quest items only
(paid at once, body hidden). For anything else the body was left lying with nothing behind it.

## Proposed fix (decision for the next pass, delegated)

Per OT3-644, the corpse belongs to its killers. Two ways to honour that:

1. **Loot it, as in vanilla (preferred).** At a fork death, give each member a per-character corpse container seeded
   from the actor's content inventory: the record's NPCO plus what the peer's variant held at death, without the quest
   items already paid. Each member sees and takes only from their own copy; once taken, an item is never given again
   (the fact is permanent). It needs a per-character container state for the ref (cell doc rows keyed by charId, or
   the character doc), the ContainerOpen/OpRequest path to serve it in place of `phaseRefused`, item-source credit
   (`itemSources.credit 'loot'`) so nothing is logged unexplained, and a scenario (two players kill Thavere and each
   loots her once).
2. **Hide it (the minimal fix).** Move OT3-758's `hideBody` ahead of the `items.length === 0` return, so every fork
   body leaves its killers' screens as a looted body would. That ends the confusing refusal but loses the loot.

Option 1 matches the decision and vanilla play. Option 2 is a one-line stopgap; it changes the pinned test.

## Live log read, rest (pass 29)

Nothing else new. `contain.put_refused` (117), `world.confiscated_refused` (55) and `item.unexplained_increase` (18)
are findings 058-062, fixed, unbaked. `combat.dropped` "target is busy" is a spell on a player in a menu (OT3-105, by
design). `phase.fork_capped` once (a blow withheld at the fork cap, OT3-400).
