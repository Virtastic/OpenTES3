# 466: party credit left behind every quest script that also moves an NPC (Raven Rock never grew)

- **Where:** `server/tools/scan-quests.mjs` (`handOnBlocker`, phase-quests.json `scripts`).
- **Who:** a party member credited a stage whose line starts a global script. Alone, or beside strangers: not affected.
- **What:** finding 097 hands on the scripts a stage's line starts, but only those that do nothing except keep their own state
  and write the journal. ColonyTimer (CO_1 50 and 310) also moves three settlers into Raven Rock, so a friend credited
  CO_1 50 never ran it: their ColonyState stayed 0, Colony_update never moved, and every Factor quest that asks for a colony
  state stayed shut. The same for MS_MatchMaker 90/100/110 (MatchMakerTimer: 118 never comes), MS_Warlords_a 30
  (Warlord_aScript is the only writer of 35), A2_4_MiloGone 20 (Mehra stays in the prison), B2_AhemmusaSafe 20-50,
  A2_3_CorprusSafe 100, CO_11 60/70, MS_EstateSale 70, MS_Thief 30, BM_Trees 40, BM_Missionary 130 and, outside these
  presets, EB_Bone 20, EB_Unrequited 80/95, DA_Boethiah 60, HR_Stronghold 250, MS_HentusPants 100, MV_VictimRomance 110/115.
- **Severity:** high (CO_1: the East Empire line stuck), medium for the rest.
- **Fix (OT3-1871):** an order to a **named** actor or object is safe on the friend's own engine: it lands in the friend's own
  phase. Still never handed on: an order with no ref (it means the writer's speaker), anything on the player, a fight
  against the player, PlaceAtPC, a script that starts one of those. Those are finding 467.
- **Proof:** `questcredit.test.ts` "finding 466"; `questaudit-mq.test.ts` "never leaves behind the quest engine" over the retail
  files. Both fail on the old scanner. Peer rebuild (tables). No engine rebake: `MP_ClientScriptStart` exists (OT3-292).
- **Not repaired:** a character already past CO_1 50 without the timer. ColonyTimer never stops, so a character with CO_1 >= 50
  and no `colonytimer` in its scripts is exactly such a one: an operator can start it, an automatic repair is not written.
