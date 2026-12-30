# 2139: with the simulator away, your spells, and your weapons behind the next door, killed people for real, on your page alone

- **Where:** `mwmp/puppets.cpp` (`isHurtElsewhere`, `recordMagicHit`). **Ticket:** OT3-3266.
- **Who:** everybody who fights or casts at somebody while the simulator restarts after a crash. **Severity:** medium (rare; the page and the world disagree about a death).
- **How it should be:** nobody wins or loses a fight in that time (328, 1789). A blow at a copy is cancelled.
- **What went wrong:** that held for blows at those who had been a copy before. A spell asks the engine whether its target is hurt elsewhere, and so does a blow at somebody who
  never had the copy's script (everybody in a cell entered in the gap). The answer was "yes, while a simulator is up". So they were hurt here, and died here. Their death ran their
  script on this page (`OnDeath`: a stage of a quest), the body could not be emptied, and when the simulator was back they stood there again.
- **Fix:** the answer is yes for everybody but the page's own player, simulator or not; the exceptions stay those of 1467 (a character in the making, the two rooms of the opening). A spell
  thrown at an NPC in the gap is not kept: it would have landed on them, minutes later, when the simulator was back. A spell on a friend goes out as always.
- **Not changed:** the people here still walk and swing in the gap, as pictures (1789).
- **To prove it:** `server/test/hurtelsewhere1467.test.ts` ("finding 2139"), `pagefight1433.test.ts`, the syntax gate. Found by reading; not played.
- **Needs:** engine rebake. The live build of 9 December has it.
- **How long the gap is** (worked out, not measured on the live server): 5 to 8 s after a crash of a simulator that had been up for more than 6 minutes, with 867; about 20 s if it was younger or on a build without 867 (two harness runs: 19.6 and 19.8 s); 30 to 300 s and more when it dies again and again. There is no shortest gap for this fault.
- **State:** written on 23 December (27f933d0f), held back until after the release, brought over in January; test results on the ticket. One thing was put right on the way: with
  the simulator away the page would have asked for its friends' bodies, too, whether they start a fight; they keep their mark in that time, and are not asked.
