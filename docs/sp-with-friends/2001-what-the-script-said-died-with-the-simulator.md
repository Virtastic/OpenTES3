# 2001: what a quest script told an NPC died with the simulator, and the script waited for good

- **Where:** `server/src/core/scriptorders.ts` (`no_holder`), `aiwaits.ts`; `openmw/files/data/scripts/mp/scriptorders.lua` (`holdOrder`).
- **What the player sees:** the simulator goes down for some seconds (a crash, a restart). Somebody a quest had sent on a walk stands still afterwards:
  Fargoth never reaches the stump. Somebody the script told to do something in just those seconds never does it.
- **Why:** a script says "walk there" or "cast this" once and goes on; after a walk it asks `GetAiPackageDone` until he is there.
  - A walk makes the character's own copy (finding 1360). The new simulator gets the copy, its pack, its fight and its bars again, but not
    where it was going. (The shared NPCs' walks are in the cell's snapshot, finding 862.)
  - An order that came while nobody simulated the cell was dropped (`script_order_dropped ... no_holder`).
- **Who:** anybody at such a quest step when the simulator goes down, alone or with friends. **Severity:** medium (rare; the step is lost).
- **Fix (OT3-3083):**
  - The server keeps with each walk who was told of it (`aiwaits.ts`). If that simulator is gone and the walk is not over, the next one is told
    it. One that has it is never told again.
  - What scripts say while no simulator is up is kept for five minutes at most (`unheard.ts`), of a state (walk, fight, mood) the last word, and told in its order.
    A walk said in a conversation too.
  - Both go through the same checks as at first, 3 s after the new simulator has the cell and once its character sees it.
  - The simulator keeps an order to somebody whose cell is still loading for up to 10 s, as it does for a copy (findings 630, 1474): until the body has
    its scripts and what the server had kept for it (finding 862), which would undo a mood or a health said before. At most 64 such, beside the 64 for copies.
- **From the review:** three things went wrong with this first form.
  - Somebody sent on a walk who had joined the player before he arrived was told the old walk by the next simulator, and left them. Who goes with the character is not told one.
  - An order from the gap was told although the script had said something newer to the new simulator in its first seconds: an NPC turned back to the first place, or a fight that had been
    called off began again. What is said anew replaces it.
  - A walk nobody took (the walker had died) was offered at every pass for good; after five tries it is not. Nor is anybody told who is dead for everybody.
- **Proof:** `server/test/simorders2001.test.ts` (two of its first three cases failed before; the fourth is two friends who wait for one walk; five of the six from the review failed on the first form), Lua runner "finding 2001". Not run with a real simulator.
- **Left:** the server itself restarting: walks and orders are in memory (finding 703 says why). The script then asks for an arrival nobody
  reports; its next order, or leaving the place, helps.
- **Needs:** server and simulator image (its Lua).
