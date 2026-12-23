# 1620: Paid with the friend, and once more for their own copy

- **Where:** party credit (`server/src/core/quests.ts`), the quest tables (`server/tools/scan-quests.mjs` `stageHandIn`, `phase-quests.json` `handIn`).
- **What a player sees:** two friends each carry Tarer's book. One gives theirs to Trebonius Artorius and both have his two potions
  (`MS_Apologies` 10). The other gives him the second book and has four. The same with Odral's forged deed (`HH_ReplaceDocs`): credited with
  Crassius Curio's Amulet of Domination (50), the friend sells their own deed to Rovone Arvel for the Murdrum Ring (55).
- **What one person gets in the original:** one reward. The book or the deed is gone with the first.
- **Who:** two friends on the same step. **Severity:** low (a second levitation potion and cure potion, 275 gold; or a second trinket).
- **Cause:** the friend keeps their own copy, as with every credited hand-in, and these lines ask for the copy and not for a stage that
  is still to come. [789](789-paid-twice-for-odrals-deed.md) had closed the same traitor and left the other one open.
- **Fix:** the scanner names the stages whose line stays open to whoever stands there with the thing: three in the three games. There the
  friend who holds it is credited with the stage and not with the reward: their own hand-in pays them, once, and with the deed they may
  choose their traitor, or Odral. Who holds nothing to hand in is paid with the credit, as before, but once: when the
  second friend sells their deed to the other traitor, nobody who had the first one's reward is given the second.
- **What was looked at:** all 261 lines of the three games that take a thing, pay and write a stage, by the game's own order of lines. At all others
  something else answers once the stage is reached, or the second time pays only what the credit left out (gold: `MV_BanditVictim`, `HH_BankFraud`),
  or the speaker is gone (`IC25`, `IC26`), or it is a second key to the same chest (`BM_Retribution` 100, left alone). Of the 16 scripts that take
  something and write a stage none pays a friend twice; the shrine at Koal Cave pays for every wax in the original too.
- **Left open:** a friend who lays the book or deed down before the credit is paid with it, and can pick it up and hand it in afterwards.
- **Proof:** `server/test/handin1620.test.ts` (all failed before but one: Rovone first and Crassius after was right, because the journal does not go back). Not played.
- **Needs:** the peer image (server and tables). **Ticket:** OT3-3086.
