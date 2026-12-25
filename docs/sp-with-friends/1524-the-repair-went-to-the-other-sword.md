# 1524: with two swords of one kind, the repair of the worn one did not reach the body on the simulator

- **Where:** `openmw/files/data/scripts/mp/reconcile.lua` (`applyItemStates`, `itemStatesToApply`).
- **What:** you carry two swords of one kind, one worn to 100, the other good. You repair the worn one, or a smith does, or
  you fill one of two equal enchanted rings with a soul gem. The simulator's body of you wrote the new figure onto the sword
  whose condition was nearest to it: the good one. When the good one was as new, nothing was written at all.
- **Then:** the worn sword stayed worn on the body that fights, and the body's next report says so; of two figures the lower
  one counts, so the player's sword should be worn again some seconds after it was paid for (this second half by reading).
- **Reproduce:** Lua runner "finding 1524". In the game: two weapons of one kind, use one, have it repaired, look at it
  again after a few seconds of walking.
- **Who:** everybody with two of a kind, alone too. **Severity:** high (money and hammers for nothing).
- **Fix (OT3-2735):** the simulator is told of every item of the kind, and writes only what changed. It now also uses what
  it is told of the unchanged ones: they take their own item first, and the change goes to the one that is left.
- **Proof:** Lua runner "finding 1524": four checks failed before and pass now, two controls. Peer rebuild; the file is in
  the engine's data too (engine rebake). No game has run.
