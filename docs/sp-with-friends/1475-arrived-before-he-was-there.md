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
  - **A friend who shares the copy** gives the same order a moment later, and it is dropped as a repeat. They were not noted as waiting; a reload left their script waiting
    for good. Now they are.
- **From the review (the first fix, 4ca7a01b3, had two faults):**
  - It asked only whether the friend had an arrival of that body, not of which order. From the second leg on, the friend was told "arrived" the moment they gave the order, and
    their script sent him on. A wait now carries its order, and the server remembers the last orders each body was given (`walks`). A repeat of the order he is on waits. A
    repeat of an earlier one (the friend runs behind) is over. One not sent off yet, because somebody talks to him, waits.
  - An arrival told while the page was already behind a door's loading screen was lost, once the player stayed inside for over a minute (the page keeps the word for 60 s). Whoever
    leaves within a minute of being told is told again when they are back.
- **Proof:** `server/test/strangerwalk1360.test.ts`, six cases "finding 1475"; `server/test/twofriendswalk1475.test.ts`, two friends over ten legs, taking turns, and with a door
  in between. The cases of the review failed on 4ca7a01b3. Not played. Server only.
- **A restart during a walk** (named in finding 703) is finding 1476.
- **Seen again, 25 December, 03:11 UTC, on 58edf8bd4 (s2066, two friends):** the second friend's page was told that Rolf and Grerid had arrived 0.1 s after the first friend's order sent them off. The walk is skipped,
  the quest goes on to its end. The scenario had passed on 65b8c54f and 36aaf16f6. **Cause and mend (c67dfdd5e):** it was no arrival at all. The script goes on in the next cell, where the page files
  nothing; back in the first cell the server sent the page the numbers of the first walk again. What a login filed itself for such a script is not sent back to it now. Proof: `server/test/ownlocals3047.test.ts`;
  played: s2066 on c67dfdd5e, six of six rounds green, two of them whole. Left: a connection that drops and comes back in the same page, and a page closed in the next cell.
- **Ticket:** OT3-3047.
