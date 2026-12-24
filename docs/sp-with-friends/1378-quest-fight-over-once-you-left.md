# 1378: a quest's opponent stood calm for good once you had left the fight

- **Where:** `server/src/core/calledout.ts` (new), called from `server/src/core/scriptorders.ts`; `PlayerDoc.calledOut`.
- **Who:** whoever leaves such a fight by Recall, an Intervention, a door, a death or a reload. **Severity:** high for
  Karrod (TR_Champion, Tribunal's main quest), medium for the others. **Ticket:** OT3-2588.

## What the player saw

They fight Karrod before King Helseth, and die, read an Intervention scroll or lose the page. Back in the throne room the
doors are barred ("while the duel is in progress") and Karrod stands there and does nothing. To go on they must strike a
peaceful man in front of the King's guards. The same with the challengers of the Arena after a reload inside the pit (697's
open point), the settlers of Raven Rock (CO_13), Gamin and Sabinus (CO_1), Heart-Fang in the hunt and others: about 50 retail
scripts set somebody on the player.

## What the original does

`StartCombat Player` runs once: `KarrodMovement` gives it and stops itself. The combat package stays with the opponent and is
saved with the game, so he attacks again as soon as the player is back.

## Cause

Online the opponent is a private copy (`phase/fork.ts`). It goes away with the player, and the shared one, who never fought,
stands there on their return. The script has done its part and says nothing more.

## Fix

The server keeps the order on the character and gives it again, once, a moment after they are back in the opponent's cell. It
forgets it when the script calls the fight off (Karrod yields), when the opponent is dead for them, or when a quest that
script reads has moved on meanwhile (a friend's credit). It is a new copy in the player's own phase: a stranger in the room
sees nothing of it, and a party friend beside them is drawn in as at the first time.

Not covered, on purpose: a fight the player began with a blow or a taunt. That one is over when they break it off.

## Proof

`server/test/questfightleft1378.test.ts`: leaving and coming back, a friend who fights on alone meanwhile, a reload, the script that writes its journal beside the
order, and the three ways it ends. The first two failed before the fix ("he fights them again", "the duel goes on"). In a
browser: s2158 leaves Karrod by Recall, death and reload, one verdict line each, and once beaten. Server only (peer image); it needs `[sharing] scriptClasses` on, as every script order does.

## Played on `65b8c54f`, 24 December, 11:34 UTC (s2158, WebGPU, script classes on)

- **Reload: passed.** The server gave the order again and Karrod attacked.
- **Death: he stood calm.** A fell at 11:31:21.545 and was sent back at once, into the throne room itself. From then until 11:32:37 there was no
  order, no target and no blow. Then the scenario gave the order by a seam. Its verdict reads "not judged", because it waited for A outside the room.
- **Recall: not judged.** A cast 8 times while Karrod was striking; the last try cost the magicka (92 of 110) but brought no jump. A guess: each blow broke
  off the cast. On the same build Recall worked in s2036, where nobody struck the caster. **Won: not judged,** he was not beaten in time.

**Why, after a death (read, not proven by a test):** the server gives the order again only to somebody who was away from the opponent's cell
(`calledout.ts`, `sweep`). The dead come back at the town's point. In Mournhold that is where they last came into a room, because every cell there is
an interior and only an outdoor point is kept (`connection.ts`, `noteShrine`). So whoever falls to Karrod stands up in his room, was never away, and gets no fight.
That should hold for a player who came in by the door as well (read); the scenario came in by a seam.

**What helps the player meanwhile:** loading the page again (played: he attacks), or striking him (played: he fights).

**After a death in the same room: decided, January, OT3-3454.** The mend must also not make an endless death behind barred doors; the ticket says how.
