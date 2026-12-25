# 2067: the package for Caius, once lost, came back only to somebody who had not asked the way yet

- **Where:** `openmw/files/data/scripts/mp/quests.lua` repairChargenExit.
- **What:** the captain hands over the package for Caius Cosades once, and the main quest begins by giving it to him. A login puts it back into
  the pack of a character without it, but only at journal stage 1. Asking the way writes 2 (Elone), 5 ("Caius Cosades" to anybody) or 10
  (Bacola Closcius), so nearly everybody is past 1 long before they reach him.
- **How to reproduce:** ask anybody about Caius Cosades; put the package down where somebody else picks it up, or into a body that is cleared
  away; log in again. Caius: "Goodbye", and nothing else, for good. In the original it lies where it was left.
- **Who:** anybody who puts it out of their hands before Caius has it. **Severity:** high (the main quest ends at its first step), rare.
- **Live:** one login (2026-12-20) had it put back: the server's record had none at the start and one three seconds later. The server counted
  that as a gain from nowhere (`item.unexplained_increase`, only counted). Why it was missing is older than the log. Nobody is known to be stuck.
- **Fix (OT3-3212):** given back at every stage from 1 to 11. From 12 on Caius has had it.
- **Two of them:** possible (put it into a chest, log in again), before this as well as now. It is worth nothing, and Caius takes one, once.
  If the page closes between his taking it and the answer (finding 436), the question is asked again and the new one stays in the pack.
- **Proof:** the Lua runner, "finding 2067": once at 1, 2, 5, 10 and 11, not to somebody who has it, not at 0, 12, 14 or 22; four of
  them fail without the fix. The stages and Caius's lines were read from the game's data.
  **Played: PASS** (`s2241`, 98b03052f, 25 December, 11:43): the package laid down is back at the next login, once, and Caius takes it.
- **Ships with:** the engine image (client Lua).
