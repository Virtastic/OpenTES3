# 1700: a repair or a recharge was undone when the simulator reported at that moment

- **Where:** `server/src/core/playerstate.ts` `handleAvatarItemStatesBatch` (the answer `SelfItemStates`), `global.lua`
  `MP_SelfItemStates` (the page writes what it is told).
- **What:** a smith's repair, a hammer's, a recharge with a soul gem and a cast from a ring change the item on the page at once. The
  server hears of it with the next declaration of the pack, up to two seconds later. The simulator reports the body's items
  every ten seconds, and every two while anything in the pack recharges. The server answered every report with the figures of
  every item, new or not, and the page wrote them. A report between the repair and its declaration put the old figure back.
- **Result:** the gold, the hammer's use or the soul gem was gone and the item was as worn or as empty as before. The other way
  round, a cast from a ring cost nothing.
- **How often (by the beats, not measured):** the declaration is one second away on average. That is one repair in ten, or up to one
  in two for somebody who carries an enchanted item that is not full, while they have moved in the last five seconds.
- **Reproduce:** carry a used enchanted ring, have ten things repaired one after the other, look at the list again.
- **Who:** everyone, alone too. **Severity:** high (gold and soul gems for nothing). Live build: has it.
- **Fix (OT3-2870):** the server no longer tells a page what the page's own last declaration already says. Wear from a fight, a
  drain, a new soul and a claim the server did not believe differ from it and are told as before. Second: a body whose charge is
  less than half a point behind has cast nothing (both sides recharge on their own); it no longer counts as the simulator's newer
  word, which threw out a recharge declared at the same moment.
- **Proof:** `undeclared1700.test.ts` on a running server with a played simulator (fails before). The race itself was seen in a running game: s1030's note
  OT3-1606 (a recharge written back before it was declared; there a forged one, so it was welcome). The fix has not been played.
- **Left:** a report that does bring news of any item of the same kind (it was hit in the last two seconds) still wins over a repair not yet
  declared.
- **Needs:** server only. Related: 1697 (the same with Azura's Star), 720, 1524.
