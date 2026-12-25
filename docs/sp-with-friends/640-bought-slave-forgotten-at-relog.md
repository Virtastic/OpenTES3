# 640: a slave bought from Savile Imayn forgot the sale at the next relog

- **Where:** `server/tools/scan-quests.mjs` (`memberWrites` -> member-writes.json). Retail: Savile Imayn's
  dialogue, topics `ciralinde`, `davina`, `jadier mannick`, `manilian scerius`, `menelras`, `s'bakha`.
- **What:** the sale runs `"Ciralinde"->PositionCell ... "Tel Aruhn, Underground"` and
  `Set "Ciralinde".slaveStatus to 2`. Savile stands outside (15,5), the slave below in the pit. Finding 130 lets a
  client file a local it writes in another cell, but only for the rows of member-writes.json, and those came
  from scripts alone. So the client did not watch `slaveStatus`, and the server would have refused it as out of reach.
  - Until the relog the buyer's own engine still held 2, and all worked.
  - After a relog the slave was back to 0 ("cannot be freed without the key", there is none), while Savile's own
    `ciralindeBought 1` was filed ("You already purchased"). 1000 gold gone and the slave could never be led away
    or freed.
  - S'Bakha stands beside Savile, so the conversation's watch did see the write, but by then the same result had put him
    in the pit: filed under a cell out of reach, refused.
- **Reproduce:** buy one, relog before going down, talk to the slave. `questscan.test.ts` "finding 640".
- **Who:** one player is enough. **Severity:** medium.
- **Fix (OT3-1957):** `memberWrites` also reads dialogue results: writer cell = where the speaker is placed (or the
  info's cell filter), target cell = where the same result sends the object (PositionCell), else its home. Retail
  diff: these six rows and `galms seles.known` (Godsreach -> the Winged Guar, a `latest rumors` line). The server and
  client halves are those of findings 130 and 499.
- **Proof:** the scanner test fails before, passes after; memberwrites.test.ts covers the filing and the login restore.
  Needs a peer rebuild (tables) and, for the client half, the engine rebake of finding 499. Not played.
