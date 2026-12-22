# 109: A party member credited a stage did not get the spells its line gives or takes (the Corprus cure) (OT3-1566)

- **Where:** `server/tools/scan-quests.mjs` (`parseScript` `spellGives`, SPEL types, phase-quests.json `spells`),
  `server/src/phase/effectcheck.ts` (`stageSpells`), `server/src/core/quests.ts` (`creditParty`),
  `server/src/server.ts` (`creditSpells`).
- **What vanilla assumes:** one player drinks Divayth Fyr's potion. His "potion" result (Choice 5) writes
  A2_3_CorprusCure 50 next to `player->removespell corprus` and the common, blight and corprus immunities.
- **What happened with two:** A and B, both on A2_3_CorprusCure 46, stand at Tel Fyr. A drinks the potion, and
  party credit moved B to 50. Divayth's potion topic answers "It worked" to anyone at 50 or above. B's journal said
  B was cured, but B **kept Corprus for good** and never got the immunities. The cure is unique, so B had no other way to get it.
  The same gap hit TR_MazedBand 100 (Almalexia's Light), MS_CrimsonPlague 170 (Grace of Almsivi), HT_MineCure 20,
  BM_Ceremony1 100 (summon wolf), BM_BearHunt1 100 (summon bear) and BM_BearHunt2 100 (bonewolf).
- **Who / severity:** high for the main-quest corprus cure; the others lose a spell reward.
- **Fix (unbaked: peer):** the scanner records, for each stage, the spells that every writer's block adds to or
  removes from the player, using the same intersection rule as items (095). Diseases and blights that a writer adds
  are left out (a kill's disease is OT3-616's business). Choice lines that give different spells (MG_Sharn_Necro,
  IC2_muck, TR_MissingHand_02) drop out on their own. Party credit puts the spells on the member's record first
  (with source `p`), sends `SelfSpells` {add, remove} and an `AvatarRestore` cure for anything removed. On retail
  data this covers 10 stages.
- **Proof:** `server/test/questcredit.test.ts` "party credit hands on the spells ... (finding 109)" checks the
  parser, the table and the credit. The old code had no `spellGives`, so this test fails on it.
- **Needs:** a peer (tier2) rebuild (phase tables + server). No rebake is needed: the client already handles `SelfSpells`.
