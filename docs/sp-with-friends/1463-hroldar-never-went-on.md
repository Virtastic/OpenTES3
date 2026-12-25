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
with classes off, was tested on the server; `secondescort1463.test.ts` fails without the server's half. The solo row `co_9a` had stage 30 set for it.
**Seen in a game** (24 December, 08:55 UTC, s2236 on 65b8c54f, WebGPU, classes on): at the first halt after 10 s, on by himself, within 63 units of the second place after 45 s, and 30
written there. The release head: ____.

**Left, not mended (OT3-3451, after Christmas):** once 30 is written he is back at the fort's gate, 4,744 units from the player, though his words still open. Seen once, in that run's last look; the cause is
read in the code: at the second place his script says AiWander, which ends the escort, and `Escort.end` (`escort.ts`) keeps the place of an NPC only when the walk ended in another cell. The second
place lies in his own, -22,17. The same is to be expected of any escort that ends in the outdoor cell where it began. By the retail file no step is lost: from stage 50 on his greeting gives the note
wherever he stands. Stages 50 to 70 after such a walk have not been played.

**Needs:** peer rebuild (Lua); server rebuild for its half.

**Plane:** OT3-2673
