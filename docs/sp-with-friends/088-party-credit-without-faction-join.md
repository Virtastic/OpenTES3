# 088: A party member credited a quest stage was not joined to the faction that stage's dialogue joins

- **Where:** `server/src/core/quests.ts` (`creditStanding`), `server/tools/scan-quests.mjs` (`parseScript`
  `standing.join`, phase-quests.json `standing.<i>.join`), `server/src/phase/effectcheck.ts` (`stageStanding`).
- **What vanilla assumes:** one player, who hears the line that joins them. Caius's "Report to Caius Cosades"
  writes `Journal A1_1_FindSpymaster 14` with `PCJoinFaction "Blades"`; Sul-Matuul's "initiation rite" writes
  A2_1_MeetSulMatuul 45 with `PCJoinFaction Ashlanders`; A2_6_Incarnate 50 joins the Nerevarine faction.
- **What happened in multiplayer:** party credit copied the stage (and since 085-087 its topics, standing and
  globals) but not the join. The member's journal is past the joining line, which never shows again: never a
  Blade, so the Blades trainers (PC faction filter) refuse them and every later Blades PCRaiseRank credited to them
  is skipped by 086's good-standing rule (Caius's "Orders" at A2_1 1).
- **How to reproduce:** two players in a party, both at A1_1_FindSpymaster 10; A reports to Caius (14). B's journal
  is at 14; B is in no faction; Rithleen has no "Blades Trainers" line for B.
- **Severity:** medium (main quest: lost Blades membership and ranks for good).
- **Fix (unbaked; OT3-1534):** the scanner lists the factions a stage's block joins, kept only when every writer
  joins (retail: a1_1 14 blades, a2_1 45 ashlanders, a2_6_incarnate 50 nerevarine; ic0_imperialcult 1, ic_guide 2
  and mt_writoran 10 are first stages, which credit never gives). creditStanding joins a non-member at rank 1
  before the stage's rep/raise and sends FactionUpdate (the client applier joins). Never a faction that expelled
  the member; a member keeps their rank.
- **Proof:** `server/test/questcredit.test.ts` "party credit joins the member..." (fails on the old code); tsc,
  questscan, effectcheck pass; the retail scan lists the six join stages above.
- **Needs:** a peer (tier2) rebuild. No engine rebake.
