# 1761: a ring that only casts a light got the player a mark

- **Where:** `server/src/core/worldstate.ts` (`ObjectSpawnRequest`).
- **Who:** everybody at four places of Bloodmoon, and each friend whose page runs the same script: the death of Hroldar the Strange (`hroldar_ring`),
  the ghost of Ulfgar (`ulfgar_ring`), the ritual (`ritual_ring`) and the Glenmoril ravens (`glenmoril_ring_bm`). Classes on or off. **Severity:** low:
  nothing is refused, but the mark (`unowned_drop`) is the one for a forged item.

The script places a ring that casts a light and is gone three seconds later. The server marks anybody who puts something into the world that they
do not hold. Nobody ever holds these rings.

- **Fix:** no mark for these four, by name, unless the page says they come out of the pack. They are the only items a retail script places; everything
  else it places is a light or a creature, which take another way. A rule for everything worth nothing would have let reports and keys through.
- **Proof:** `server/test/effectring1761.test.ts` on a real server, one player and four. A valuable thing, a key, a report worth
  nothing, or a ring "from the pack" is still marked.
- **Needs:** server. **Ticket:** OT3-3081.
