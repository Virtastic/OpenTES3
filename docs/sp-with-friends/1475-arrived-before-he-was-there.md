# 1475: a walk was over before it was walked: an old "arrived" was told again after the next order

- **Where:** `server/src/core/aiwaits.ts`, `worldstate.ts` (`walkDone`, `sayArrived`, `aiRepeated`), `scriptorders.ts` (`repeat`).
- **What the player sees:** Uryn Maren goes to his ore and back for Carnius (CO_6a 40) in 18 seconds: each leg is called done before he is there, and he speaks to the player
  somewhere on the way. The quest goes on, the walk is not seen.
- **How to reproduce:** s2065 on 60271e3a, player 3: each of the ten orders comes about 0.2 s after a cell message to that player, not after an arrival.
- **Who:** whoever's NPC lost a copy in the middle of a walk (the player went away, or their story moved on) and then got the next order. **Severity:** high.
  **Live:** not there in this form (it came with finding 1360).
- **Root cause:** when a copy goes away, its walk is filed as arrived under the actor itself, so that the script does not wait for good. The next order was filed under the new copy
  and left that entry alone. It said "arrived" with every cell message from then on.
- **Fix:** an arrival belongs to one order.
  - A new order of a character to an actor clears every older arrival of that actor for them.
  - An arrival is told once to a page, and again only after a new login. Told with every cell message it could also meet the next order on its way.
  - A script that gives the same order again (a reload put it back a step) is told at once when that walk is over; the order itself is dropped as a repeat, as before.
  - **A friend who shares the copy** gives the same order a moment later, and it is dropped as a repeat. They were not noted as waiting; a reload left their script waiting for good. Now they are.
- **Proof:** `server/test/strangerwalk1360.test.ts`, three cases "finding 1475". Not played. Server only.
- **Still open** (named in finding 703): a restart of the server during a walk. Nobody remembers that walk, and the script waits.
- **Ticket:** OT3-3047.
