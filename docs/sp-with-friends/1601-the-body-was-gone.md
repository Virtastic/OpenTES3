# 1601: the body was gone before the friend had searched it

- **Where:** `creditParty` in `server/src/core/quests.ts`; `stageFound` in `server/tools/scan-quests.mjs` (`found` in `phase-quests.json`).
- **What:** the wise woman of The White Guar (MS_WhiteGuar) wants the amulet from the dead healer's body. The leader takes it and tells her; that
  line writes 70 and takes the body away. A friend beside them is credited 70, and their own copy of the body goes with that stage too. Her last line (80)
  asks for the amulet in the friend's own pack.
- **How to reproduce:** two friends in a party on the quest. Only one searches the body, both go to the wise woman, that one talks to her, the
  other leaves before the amulet is handed over.
- **Who:** a credited friend who had not searched the body. Not caused by script classes: found by the sample that runs with them off, and credit
  does not look at the switch.
- **Severity:** medium: one side quest and its shield, but for good.
- **Fix:** the scanner names every stage whose lines all ask for an item, leave it with the player and take away whoever carried it, while a later line of
  the quest still asks for it. The credited friend gets the item with the stage unless it is in their pack. The retail data has exactly one such stage.
- **Left as it is:** who had searched the body and sold the amulet, or put it away, before the credit gets a second one (640 gold, once per
  character): the last line asks for it in the pack.
- **Proof:** `bodygone1601.test.ts` (both tests failed first; the second reads the retail masters). Eleven other stages take away somebody who carries
  a quest item; no later line of those quests asks for it.
- **Ships with:** a peer image build (tables and server). No engine rebake. OT3-2835.
