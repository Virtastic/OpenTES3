# 2544: whoever fell to Karrod stood up in his own room, and he stayed calm for good

- **Where:** `server/src/core/calledout.ts` (`walksUp`), `worldstate.ts` (`actorSpot`). The second half of finding [1378](1378-quest-fight-over-once-you-left.md).
- **Who:** whoever dies in a fight a quest began, and stands up in the same cell or beside it: all of Mournhold, Sotha Sil, the Mortrag
  Glacier, a fight outdoors near the town's door. **Severity:** medium. **Ticket:** OT3-3454. **Seen** on `65b8c54f`, 24 December (s2158).

## What the player saw

They lose the duel in the throne room and stand up in the throne room, behind barred doors. Karrod stands there and does nothing.
Only a reload of the page, or a blow at him, went on with the duel.

## Cause

The server gave the fight's order again to somebody who had been away from the opponent's cell, or had a new session. Whoever stands up
in his room was never away. In Mournhold that is everybody: every cell there is an interior, so the town's point is the last room entered.

## Fix

A death ends the fight for the server as well. The order is given again when they **walk up to him**: 150 units nearer to him than they have
been since they stood up, and not in the first 6 seconds, in which no foe begins a fight with them.

**Why not at once:** the doors are barred, and he is at full health after every death. Whoever is too weak would die again and again without a
second to heal or to read a scroll. In the run above that was nine deaths in 80 seconds. A blow at him begins the fight, as before.

If his place is not known (no word from the simulator yet), 150 units from where they stood up count.
A fight between two others that a quest began (finding 1478) does not end with the player's death, and is not touched.

## Proof

`server/test/questfightleft1378.test.ts`, "finding 2544": the first one is red without the fix. s2158 has a verdict of its own for it (25440)
and now walks up to him after the death; it also casts its Recall from the far end of the room. Server only (peer image). **Not played.**
