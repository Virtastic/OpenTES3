# 094: Party credit made a friend's dialogue Choice for a member

- **Where:** `server/tools/scan-quests.mjs` (`choicesAndChains`: phase-quests.json `choices`, `chains`),
  `server/src/phase/effectcheck.ts` (`choiceGroups`, `finishChains`, `choiceStages`), `server/src/core/quests.ts`
  (`creditParty`), `server/src/server.ts` (`choiceBetween`, `endingContinues`).
- **What vanilla assumes:** one player answers each dialogue `Choice`. Many quests close or fork on the answer:
  MV_InnocentAshlanders 30 "agreed" / 40 "decided against" (a finishing stage), 80 refused / 85 accepted the hides;
  HH_BuriedTreasure 100 gold / 110 killed; TG_DartsJudgement 100 sold / 105 kept; MG_Apprentice 100/200.
- **What happened in multiplayer:** finding 093 only treated endings as a choice when two of them set one global to
  different values. Everything else went "only forward": a friend declining closed the quest for an undecided member
  beside them (their own help never possible), and a member who had answered one way (80) was moved to the friend's
  other answer (85). Separately, 093's "never move a member from one ending to another" also stopped plain progress
  through a finished-flagged stage that goes on: BM_WolfGiver 110 (flagged finished, the ritual's script then writes 120)
  is one path, not two endings, so a member at 110 lost the friend's 120 (cured).
- **BM_WolfGiver, the lead from 093:** not a choice. The retail data has one path (20 refused / 30 accepted the witch,
  now a choice group; 110 -> 120). Hircine's ending is not in this quest.
- **How to reproduce:** two players at MV_InnocentAshlanders 10. A tells Marsus Tullius "No": B's journal reads 40
  and the quest is closed for B.
- **Who:** any party taking dialogue decisions together.
- **Severity:** medium (a quest closed or forked for the member, for good).
- **Fix (unbaked; OT3-1544):** the scanner groups the stages written by the answers to one Choice question (the INFO
  offering `Choice "..." n "..." m`, and the same topic's INFOs filtered on those values): 205 groups in retail. A
  finishing stage in a group is a choice (124 endings in 74 quests, beside 093's global-based ones) and is never
  credited; a member already on one answer of a group is never moved to another answer of it (paid as a helper,
  `quest.party_credit_choice`). An answer that is not an ending (30, agreed) is still shared. `chains`: a finished-flagged
  stage whose own effects, or a dialogue writer whose journal filters all hold there, go on to a later finished stage
  (101 quests; BM_WolfGiver 110 -> 120, A1_1_FindSpymaster 18/20 -> 22) is not two endings.
- **Audit (retail, three ESMs):** House, Tribunal and Bloodmoon picks made in dialogue are now in groups (HR_Stronghold
  141/145, TR_Champion 50/60, TR08_Hlaalu 60/70, BM_Smugglers 93/95, the Hortator bribes). Still shared, by design: 135
  quests with several finishing stages and no dialogue Choice or global between them (HH/HR "done" 100 vs "done another
  way" 200, Bloodmoon 100/105/110 outcomes). Those outcomes come from what the party does together (kill, deliver),
  not from one player's answer; a member who has an ending already keeps it (093).
- **Proof:** `server/test/questcredit.test.ts` "party credit never makes a dialogue choice for a member (finding 094)"
  fails on the old code; questcredit, effectcheck, helperrewards, questscan, bloodmoon-lines pass; tsc clean.
- **Needs:** a peer (tier2) rebuild (the tables are generated at image build). No engine rebake.
