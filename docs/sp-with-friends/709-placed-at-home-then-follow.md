# 709: an NPC a quest set down in its own cell, and then told to follow, did not

- **Where:** `server/src/phase/escort.ts` `start`, against findings [622](622-far-effect-on-a-quest-actor.md) and [763](763-npc-placed-in-its-cell-moved-for-everyone.md).
- **What:** Savile Imayn sells six slaves for 1000 gold each. Her line sets the slave down at the stairs of the same cellar
  (`PositionCell ... "Tel Aruhn, Underground"`) and sets `slaveStatus` to 2; `slavescript` then says `AiFollow Player`, once. The escort code took any
  NPC on record as moved within its own cell for one that is not there, and refused the order. The slave stood at the stairs and
  never followed. Before 622 the placing was dropped by the server, so there was no such record and the order went through (read, not run).
- **Who:** whoever buys a slave, with script classes on. **Severity:** high (1000 gold for nothing).
- **Fix:** such an NPC walks on from the place it was set down at, as one moved to another cell does.
- **Left:** left behind in its own cell, it is back at its first spot (as every walk that never left home), and follows again when its owner is near.
- **Proof:** `server/test/questmpplace763.test.ts`, last test, failed before (`escort_refused`). Needs a peer rebuild (server). Played: see below.
- **Ticket:** OT3-2275.

## Played on 2026-12-24 (s2035 on 65b8c54f, script classes on): he still stays

- **What the player sees:** the slave walks behind them in the pit, on their own screen only. Through the door he is gone (683 and 709 of s2035;
  the PASS of 709 there is only what the page shows).
- **Why:** the fix above is in `escort.start`, and nobody calls it. The buyer pays in the market and then goes into the pit. `slavescript` runs
  on the first frame there and says `AiFollow Player` once. A page marks an actor as the simulator's only when the simulator's
  stream reaches it, a moment later, so at that frame the line is no order (`noteAiEffect`, `ordersPuppet`): the page puts the
  walk on its own copy. What reaches the server is the claim "he follows me", refused with "follow claim without the conversation"
  (06:05:31.937), because the talk was with Savile. By the code the script's line also goes out as a `ScriptEffect` `ai` without `order`,
  which the server does nothing with and logs at debug level only; not seen in a log.
- **Not a matter of milliseconds:** the sale is always on the other side of the door, so it is so for all six slaves. The test above sends the
  line as an order, which in play it never is here. Finding 147 is the same gap for spells and skills; its remedy does not cover AI lines.
- **On the live build too:** it refuses the same claim (read, not played).
- **Who else (all scripts of the three games with AiFollow or AiEscort, read):** nobody whose quest would stop. Baladas' centurion also gets
  his line on the first frame, and finding 1431 gives it again. In the others (the white guar, Dulni, Krish, the bear, the swimmer, Hroldar,
  Rolf) the line comes while the player stands there, when the actor is marked. A friend who gets `BM_Beasts` 50 by credit and comes to the bear
  later loses her walk, but the stone asks only for the stage.
  - **Only Krish has to arrive with the player:** the door of Castle Karstaag opens beside him (`karstaagdoor2Script`). His line comes from a talk
    (75, 81), and again from his script at 80, two seconds after it told him to wander, while the player stands before him: an order in
    both cases, as far as the code shows. No log has his script's order. The door and his death on the way are findings 2211 and 2212.
- **What it costs:** 1000 gold for a slave who does not come along. No quest asks for a bought slave. He can still be set free by talking to him.
- **Mend, for January:** the server takes a client-class script's `AiFollow` / `AiEscort` of the player for the order it is, also without the mark;
  and whoever has paid already is given the walk again (their `doOnce` is 1), as in 1431.
