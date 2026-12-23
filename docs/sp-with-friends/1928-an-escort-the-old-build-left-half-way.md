# 1928: who logged out on the live build in the middle of an escort found the NPC standing there for good

- **Where:** `server/src/phase/escort.ts` (the 2 s pass), `fork.ts` (`returned`).
- **What:** an NPC who follows you waits where you left it and follows you again when you are back: this build writes that on the character
  (finding 414). The live build did not. A record it saved on the way holds only the walk's number beside the NPC's place, and the
  first pass after the login takes that number off. The NPC stands at the last border it crossed, or in its own cell, and does not come along.
  Most quests order the follow once: by the count of finding 414, 28 of their beginnings cannot be repeated.
- **Reproduce:** a record with `{ t: "moved", cell, pos, id }` and no `escortWaits`, as the live build leaves it at a logout; log in, stand beside the NPC.
  Checked with the live build's own server code: an escort started there, then a logout or a stop, over the border and in the NPC's own cell. The record holds
  `moved` or `forked` with the number, and no wait, in all four cases.
- **Who:** everybody who is on the way with a quest NPC when they last leave the live build, at the latest when it stops for the release.
  **Severity:** high for them: the quest cannot be finished as an escort.
- **Fix (OT3-3128):** before the number goes, the wait is written from it, at the place on the record. A friend whose own quest is not that far
  gets the mark of finding 496 instead, and has the NPC back home once they are away from it. An NPC still in its own cell
  leaves the same trace as a fight that was cut off: it is taken for a walk only if the journal stands at the very stage whose line orders the follow.
- **Not covered:** who has logged in on the live build again since then: the number is gone from the record, and the NPC may as well have
  been set down there. Staff can help (`docs/PLAYTEST-OPS.md`, row 2). The goal of an escort that walks ahead by itself is not on the record: the NPC follows instead.
  A hireling whom no quest names (nobody on live had one by the count of finding 740).
- **A party on the way (one NPC, two characters with the same number):** each of them has the wait written on their own record. There is one
  NPC: it follows who is back first, and the other one walks it on when the first leaves. A record of the live build and one of this build
  come out the same (tested side by side). What is left for the one who is back second is finding 1929, which is not about old records.
- **Back to the live build:** no new field. `escortWaits` and `escortGuests` are the ones of findings 414 and 496; the old server does not read
  them and leaves them alone. The place stays on the `moved` fact in the shape it knows, and the NPC stands there, as it does on the live build today. On the way
  forward again a wait whose NPC stands somewhere else by then is dropped.
- **Beside finding 1476 (walks over a restart):** `walkOrders` holds walks to a place only, and an NPC with an escort wait loses its entry there: one of the two speaks, never both.
- **From the review:** a page that comes back in the two seconds before the first pass may already say "stop" to the NPC. The number was still on the record then, and
  the wait was written again from it. That order now takes the number off as well.
- **Proof:** `server/test/escortold1928.test.ts`, eight tests on a real server; with the change taken out three of the first four fail. Not played. Server rebuild only.
