# 1418: one stray blow at Almalexia made her attack again on every return

- **Where:** `server/src/core/calledout.ts` `begun`, `server/tools/scan-quests.mjs` `answersBlow`.
- **What:** finding [1378](1378-quest-fight-over-once-you-left.md) keeps the fight a script orders against its player and gives it
  again when they come back. It leaves out, on purpose, a fight the player began with a blow: that one is over when they break it off.
  But 19 retail scripts put just that into words, `if ( OnPCHitMe == 1 ) StartCombat Player`: Almalexia, King Helseth and his
  guards, Gidar, Gamin and Sabinus (CO_1), five of Raven Rock, the targets of three Morag Tong writs. Those were kept.
- **What the player would have noticed:** one stray blow, they leave, and she attacks them at every return, until a quest her script asks about
  moves on. Her next line is the one that would move it.
- **Who:** nobody yet: 1378 is not live. **Severity:** medium.
- **The original:** she stays hostile there too, and the player loads the save from before the blow. An online character has none.
- **Fix:** the scanner names a script that sets somebody on the player only under a blow, and the server does not keep its fights.
  A script that also does it for a reason of its own (ColonyAlfbrand at CO_13a 30, Dagoth Ur's Heart) keeps them, and so does Karrod's duel, which
  another script orders.
- **Proof:** "finding 1418" in `server/test/questfightleft1378.test.ts`, red before, on the wire; the list over the retail files. Not played.
- **Needs:** a server rebuild with tables. Without the new table nothing changes. **Ticket:** OT3-2630.
