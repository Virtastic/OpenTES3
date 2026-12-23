# 1463: Hroldar the Strange led you to his first halt and never went on

**Where:** the sim peer's Lua, `openmw/files/data/scripts/mp/variants.lua` (`applyCellState`); and the server's follow claim (`worldstate.ts`).

**What the player sees:** Raven Rock, Carnius Magius' side, the messenger (`CO_9a`). Hroldar the Strange leads you out of the
colony, stops, and stands there. He should go on to the wolves' place, talk to you there and give stage 30. Tirvel Balen speaks of his
report only at 30, so the quest stays at 20.

**Root cause:** his script (`colonyhroldar_b`) orders two escorts, one after the other.
- The peer gives a standing private copy its order again only when somebody else leads it. The new destination, with the same leader, was
  written down and never ordered. This happens with script classes on and off.
- With script classes off the second order does not even get that far: the server believes "he escorts me" only in or just after a
  conversation, and the second comes minutes later.

**Who:** everybody on Carnius' side. He is the only one in the retail files whose script orders two escorts of the player.

**Severity:** high: the quest cannot be finished.

**Fix:** a new destination under the same leader is ordered. The same one said again, as every cell state does, is not. The server's half:
whoever leads the running escort may send it to another place without a conversation. A stranger and a plain follow stay refused.

**Proof:** Lua runner "finding 1463", fails without the fix. That the server passes the second destination on with classes on, and drops it
with classes off, was tested on the server; `secondescort1463.test.ts` fails without the server's half. Not seen in a browser; the solo row `co_9a` had stage 30 set for it.

**Needs:** peer rebuild (Lua); server rebuild for its half.

**Plane:** OT3-2673
