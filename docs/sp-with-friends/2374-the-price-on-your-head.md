# 2374: the friend got the credit for the errand, and stayed wanted

- **Where:** `server/src/core/quests.ts` `creditStanding`; the table is `standing` in `phase-quests.json` (`tools/scan-quests.mjs`).
- **What:** five people pay for their errand with more than gold: they have the price taken off your head (`SetPCCrimeLevel 0`). Friends who did the errand together are credited the
  stage, the things and the standing. The bounty stayed on everybody but the one who spoke.
- **Which:** Habasi (`TG_BalmoraDefenses` 100), Aengoth (`TG_DartsJudgement` 100 and 105), Big Helende (`TG_EbonyStaff` 100 and 105), Ahnassi (`Romance_Ahnassi` 45), Larrius Varro
  (`town_balmora` 30 and 35). Counted by the scanner in the three game files: these eight stages, no other.
- **Who:** thieves in company. **Severity:** low: the bounty can be paid, but the line is said once and the journal has moved past it.
- **Fix (OT3-3372):** the scanner lists the stages where every line a member can hear does it, and the credit does it too. The page, the simulator and the guards on the way hear of it.
  A theft the page had not reported yet still counts, for itself alone.
- **The whole bounty goes,** whatever it came from, as in the original: the command sets the one number to 0. A stranger beside them gets nothing. It is the same the other way round, when a
  friend hands in and the leader stands by. Where the friend's own answer decides (Big Helende's staff, Aengoth's darts), they hear the line themselves and are cleared by it.
- **Once for each quest,** kept on the character: the step said again, a new party or a new login takes nothing off a bounty earned later.
- **Before a guard at that moment:** nothing is owed any more, and the guards do not come again. His window, open or only just opening, closes by itself; a talk or a trade with
  anybody else goes on (the page, client Lua, from January; Lua runner "finding 2374", green on its own branch on 23 December, not run on the joined one). In the live release it stays
  open: whoever still pays in it gives the gold away on their own page, once; whoever still chooses jail serves one day and is let out at the prison, not put back.
- **Proof:** `server/test/pardon2374.test.ts`: the retail tables, and the real server: leader or friend hands in, a stranger beside them, an arrest
  window open for three minutes, paid in or left for jail. Not played in a browser.
- **Ships with:** a server build with its tables. No engine rebake. **Live:** 8093645c has it, by its source. The guard's window: an engine rebake.
