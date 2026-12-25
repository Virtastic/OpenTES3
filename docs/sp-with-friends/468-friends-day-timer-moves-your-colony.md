# 468: a friend's day timer moved your colony past the quest you had open

- **Where:** `server/tools/scan-quests.mjs` (`clockStages`, phase-quests.json `clock`), `server/src/phase/effectcheck.ts`
  (`clockStages`), `server/src/core/quests.ts` (`creditParty`).
- **Who:** two party members in the East Empire line (and the other day timers), one some days ahead. Alone: not affected.
- **What:** ColonyTimer counts days and writes Colony_update 10-70, each with the next ColonyState beside it. Party credit
  handed a friend's Colony_update 30 on with ColonyState 5. A member at ColonyState 3 who had not opened CO_3 yet
  skipped the only state that opens it, and CO_Choice asks for CO_3 70. The line was closed for good.
- **Same shape:** the stronghold builders (H?_Stronghold 55/100/200/300), Fast Eddie's 70, CO_4 80/90, MS_Natural 25,
  MS_Warlords_a 35, MS_MatchMaker 118, A2_6_Incarnate 3 (harmless).
- **Severity:** high (faction line stuck).
- **Fix (OT3-1873):** a stage whose only writer is an unattached global script, every write of which sits under the calendar or
  a day counter, is not credited to a member **whose own character runs that script**: their own days bring it. A member
  without the script is credited as before. A kill count is not a clock (TR_MHAttack 30, finding 163, stays shared).
- **Proof:** `questcredit.test.ts` "finding 468"; `questaudit-mq.test.ts` "day timers" over the retail files. Peer rebuild.
