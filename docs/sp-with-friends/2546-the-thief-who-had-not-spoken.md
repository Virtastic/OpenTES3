# 2546: whoever loaded the page anew before the thief had spoken never met him again

- **Where:** `server/src/server.ts` (`owedSpawns`), `content-table.ts` (`attackWordsOver`), `server/tools/dialogue-fights.mjs` (the stage in `questAttacks`).
- **Who:** anybody, alone too, in "The Thief and the Trader" (MV_ThiefTrader). **Severity:** low, the goods can still be delivered. **Ticket:** OT3-3367.
- **What the player sees:** they did not deliver Lucan Ostorius's weapons and come back to Ald'ruhn. He appears behind them. The page is loaded anew,
  or its line is lost, before he has said his words: he is gone, and so is the ambush. In the original he is saved with the game.
- **Cause:** Lucan's script places his second self once and remembers that it did. The body is the player's alone and goes with them. Only somebody a quest needs dead was
  placed again (finding [481](481-script-placed-kill-target-lost.md)), and no quest needs him dead.
- **Fix:** the same is owed for somebody whose own words set him on the player and write a stage: he stands again where he stood, until the words are said
  (MV_ThiefTrader 90), the quest has gone past them (100: delivered) or he is dead. In the three files he is the only one of that kind a script places.
- **Not mended:** a page loaded anew after the words, in the middle of his fight: he does not come again. Placed anew he would have nothing to say at that stage, and stand calm.
- **Proof:** `server/test/owedspawn.test.ts`, "finding 2546" (the first is red without the fix); the scan in `questattacks1379.test.ts`. Not played.
- **Needs:** peer image (server and tables; an older table behaves as before).
