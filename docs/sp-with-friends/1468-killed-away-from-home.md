# 1468: a quest target killed away from home stood at home again for its killer

- **Where:** `server/src/server.ts` (`deadAtHome`, the death facts of `PhaseForks` and `RespawnDead`).
- **Who:** whoever kills a named person or creature that has followed them out of its own cell. Outdoors a chase over a cell border is enough. **Severity:** medium.
- **Ticket:** OT3-2771.

## What the player sees

The one your quest wanted dead chases you over the hill and dies there. The quest counts it, and you search the body. Some hours later in the game you
pass their home, and there they stand, alive again.

## Cause

A shared death is kept for its killer as a `dead` record of their own, because the world stands the dead up again after two hours for the others. The
record was filed under the cell where the body fell. The one who is stood up goes home, and the record for that cell said nothing. A private fight begun
away from home had the same fault. Somebody a quest had moved was already filed under their home (finding 678).

## Fix

A death away from home is filed at home as well, where the actor's placement is (`actor-homes.json`). Quietly: the body stays where it fell and can be searched.
A death that passes (a respawning quest actor, a friend's kill that is not yours) passes at home too.

## Who gets what when a quest target dies in a crowd

A hostile target dies in the shared world. The server was asked for each case, with script classes on (kept as a test), and the first five once by hand with them
off: the same, only that the page reads `OnDeath` itself.

| How the target dies | Stage, count, `OnDeath` | The target afterwards |
|---|---|---|
| Two strangers strike it, one finishes it | both, once each | dead for both |
| A stranger alone, you look on | the stranger | back for you after 2 game hours |
| A guard, a fall: nobody struck it | everybody who saw it, once each | dead for them |
| You struck it and left, a stranger finishes it | the stranger | back for you after 2 game hours |
| You struck it and left, your poison kills it | nobody | back for everybody after 2 game hours |
| It follows you, or a stranger, into another cell | who struck it there | dead for them, at home too (this finding) |

What earlier tests hold already: a companion's or a summon's blow is its master's (`ondeathcredit`), a friend in the party shares the kill (`sides1180`), a peaceful
target is fought as a copy of one's own, so two parties each have theirs (`crowdquests`, `phasefork`; what a partner in it gets: finding 1469), each killer has the body's things once
(`phasefork`, findings 069 and 1103).

## Proof

`server/test/diedaway1468.test.ts`: the real server with two simulators, for the next cell, a far one and an interior. The three shared deaths and the private fight failed before the fix.
Not played in a browser. Needs the server.
