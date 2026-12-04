# 095: Party credit did not hand on the items the stage's dialogue gives

- **Where:** `server/tools/scan-quests.mjs` (`parseScript` `itemGives`, phase-quests.json `items`),
  `server/src/phase/effectcheck.ts` (`stageItems`), `server/src/core/quests.ts` (`creditParty`),
  `server/src/server.ts` (`creditItem`).
- **What vanilla assumes:** the player who reaches a stage heard the line that writes it, and that line's
  `Player->AddItem` handed them the quest item.
- **What happened in multiplayer:** a party member credited the stage (findings 085-088's path) got the
  journal, topics, standing and globals, but never the items. B8_MeetVivec 50 (the oath to Vivec) gives
  Wraithguard; a member at 40 ("maybe") credited 50 beside a friend who swore was past every line that gives
  it, so they could never strike the Heart: the main quest could not be finished. Same for TR_Blade's
  pieces, key_archcanon_private (B8 30), the Hortator belt, Helseth's guard armour; 436 retail stages.
- **Severity:** high for the main quest (a hard block), medium elsewhere (rewards lost for good).
- **Fix (OT3-1545):** the scanner emits per stage the items every writer of it hands the player (the least
  count; never gold, which the helper reward covers; never the speaker's own AddItem). Party credit gives
  them to the credited member (AdminGive, ledgered `server:questcredit`, item source `reward`).
- **Proof:** `server/test/questcredit.test.ts` "party credit hands on the items the stage's writer gives
  (finding 095)" (fails on the old code: no item). Needs a peer rebuild (phase tables).
- **Pass 23 lead (a), no defect:** A1_V_VivecInformants 55 ("promoted to Journeyman") has no writer in any
  retail ESM: a dead stage. The promotion is 50's PCRaiseRank, credited since 086. Audit: 59 finished-flagged
  stages are unwritten in retail (A2_6_Incarnate 70-80, A1_1_FindSpymaster 20, the MT writs' 110), all
  unreachable. Of 380 live finishing pairs not chained, the follow-on's writer is the member's own dialogue
  or script (A1_4_MuzgobInformant 25/30 -> 55 "blades apprentice", B8_MeetVivec 50 -> 55): a member not
  credited reaches it by talking themselves, nothing lost. The scanner comment naming 55 was corrected.
