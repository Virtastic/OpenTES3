# 1035. At each talk begun or ended, everybody near any conversation was asked whether they can see that NPC

- **Where:** `server/src/phase/ghosts.ts` `recompute`, `server/src/core/worldstate.ts` `refPresentFor`.
- **Who is affected:** everybody online in a crowd on quests: the server is busier with every talk, loot, use and cell change.
- **Severity:** medium with 200 players.
- **Ticket:** OT3-2856.

## Cause

When somebody talks to a person whom a quest took out of your world, you see them talk to a ghost. To find those cases the server
went through every running conversation, fight, loot and use in the world and asked for everybody near it, at each one begun or ended
and at each cell change. In a cell with phases it asked about people no quest had touched too, who are there for everybody.
And for each question it first worked out which world the viewer is in, before looking whether that matters for this NPC.

200 conversations one after another in one town: 4.0 million questions.

## Fix

- A person or thing no quest has changed for anybody is skipped at once: nobody is asked.
- Whether that is so is looked up before the viewer's world is worked out. This helps all other questions of the kind too (a blow, a
  death, a door).

What a player is told does not change.

## Proof

`server/test/questcrowd1035.test.ts`: 200 conversations with untouched people ask nobody, one that half the crowd cannot see asks
the 199 near it, and all are told the same as before. Fails on the old code.

Measured before the fix only (Node bench, 200 bots, script classes on, a talk every 12 s each, busy laptop, a run with throttled sockets,
so shares and not times): this took 6.3 % of the server's busy time. The gain in a crowd is not measured yet.

Server rebuild.
