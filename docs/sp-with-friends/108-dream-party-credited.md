# 108: Party credit handed a sleeper's dream to a friend awake beside them

- **Where:** `server/tools/scan-quests.mjs` (`sleepStages`, phase-quests.json `dreams`),
  `server/src/phase/effectcheck.ts` (`dreamStages`), `server/src/core/quests.ts` (`creditParty`),
  `server/src/server.ts` (`dreamStage`) (OT3-1565).
- **What vanilla assumes:** one sleeper. `Sleepers` (a global script that returns unless `GetPCSleep`) shows the
  Sixth House dreams once each, as a MessageBox, and writes A1_Dreams 1/5/10/15 (and A1_SleepersAwake 3 on the
  sleeper attack). `wildhuntStartScript` writes BM_WildHunt 20 the same way. Each dream shows only while the
  journal is below its stage.
- **What happened with two:** A sleeps in Balmora while B, a party member who is awake, co-present and already at
  A1_Dreams 1, stands beside A. A's second dream wrote A1_Dreams 5, and party credit moved B to 5 as well. B's own
  second dream (the "many rooms in the house of the Master" text) then never came.
- **Who / severity:** low. Party members on the main quest who sleep at different times. No progression is
  blocked; a one-time piece of story text is lost.
- **Fix (unbaked: peer):** the scanner lists the stages whose every writer (OT3-717 `writers`) is a script that
  reads GetPCSleep. On the retail data these are a1_dreams [1,5,10,15], a1_sleepersawake [3] and bm_wildhunt [20].
  Party credit skips those stages and pays only the helper reward, the same way it handles choices (093/094).
- **Proof:** `server/test/questcredit.test.ts` "party credit never hands a sleeper's dream ... (finding 108)": the
  scanner rule, the table, and that an awake member keeps 1 while other stages are still credited.
- **Needs:** a peer (tier2) rebuild (phase tables).
