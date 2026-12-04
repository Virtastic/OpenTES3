# 087: A party member credited a quest stage did not get the story globals that stage's dialogue sets

- **Where:** `server/src/core/quests.ts` (`creditParty`, `creditGlobals`), `server/tools/scan-quests.mjs`
  (`parseScript` `globalSets`, phase-quests.json `globals`), `server/src/phase/effectcheck.ts` (`stageGlobals`),
  `server/src/server.ts`.
- **What vanilla assumes:** one player, who hears every dialogue that writes their journal. Lusius's result that
  writes `Journal BM_Smugglers 30` also runs `Set LuciusChosen to 1`, and every later line on "weapons being
  smuggled" and "travel together" filters on LuciusChosen / ArtoriaChosen.
- **What happened in multiplayer:** party credit (OT3-90) copies the stage into a co-present member's journal (and,
  since 085/086, its topics and faction standing), but story globals are per character and never relayed (OT3-51),
  so the `Set` ran only on the talker's engine. The member's journal said "I chose Lusius" while Lusius and Artoria
  had nothing for them. Same class: TR_Blade 35/60 (KGaveBlade, BladeFix: the smith's "forge the blade"),
  TR_Assassins 10/50 (HelAss: Helseth's plot topics), H?_Stronghold 55/100/200/300 (Stronghold: "Do you want to
  discuss your stronghold?" and the construction), MS_Lookout 100 (FargothWalk), HR_GuardGuarHerds/HR_FindDalobar
  200 (ExpRedoran), the 26 MT_S_* sanguine stages (ThreadsWebspinner +1), Raven Rock's ColonyState/ColonyService.
  The retail scan finds 112 such stages.
- **How to reproduce:** two players in a party, both at BM_Smugglers 20; A tells Lusius to travel together (stage
  30). B's journal is at 30; B asks Lusius about "weapons being smuggled": no LuciusChosen line.
- **Severity:** medium (a credited member is stuck on the quest's dialogue; for a stronghold, its building never
  starts for them).
- **Fix (unbaked; OT3-1533):** the scanner lists, per stage, the plain `Set g to N` / `Set g to g + N` statements
  in the same block as the stage's Journal, for GLOB names only, kept only when every writer of the stage sets the
  same constant or increment (TR_Champion 20's KarrodFightStart 1 vs 2 is a choice and is left out). Never time,
  world, body (PCVampire, PCWerewolf ..., WerewolfClawMult), client (ChargenState, Random100) or ambient
  (MournWeather) globals; the server filters those again. creditParty writes the values into the member's doc
  (an increment counts from the member's own value, else the content default, else 0) and sends
  `GlobalVarUpdate` (the client's existing applier caches it first, so nothing echoes back).
- **Not carried:** the peer is not told (as for 085's topics): dialogue filters run on the member's own client,
  which is what matters here; a peer-run script that reads the global reads the member's value at their next
  GlobalVarUpdate/sync as before.
- **Proof:** `server/test/questcredit.test.ts` "party credit hands on the story globals..." (fails on the old
  code); the retail scan gives `bm_smugglers.globals = {"30": {"set": {"luciuschosen": 1}}, "35": {"set":
  {"artoriachosen": 1}}}`. tsc, questscan, effectcheck pass.
- **Needs:** a peer (tier2) rebuild (the tables are rebuilt at image build). No engine rebake.
