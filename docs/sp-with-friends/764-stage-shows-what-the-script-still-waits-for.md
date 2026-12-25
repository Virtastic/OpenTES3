# 764: a stage showed people the quest was not ready to show

- **Where:** `server/tools/scan-quests.mjs` `parseScript` (the effect rows' `when`); `server/src/phase/effectcheck.ts`
  `buildEffectTables` (`gatedEnables`), used by `server/src/phase/stageenable.ts`.
- **What:** when a player's journal reaches a stage, the server itself shows them the actors a script shows at that stage (OT3-681),
  because a returning player's own game often says nothing. The rule read only the `GetJournalIndex` tests around the `Enable`. Every
  other condition was dropped without a mark, so the actor stood as soon as the journal allowed it:
  - BM_Smugglers 93: Gaea Artoria **and** Saenus Lusius (retail: the one the player chose, on coming near).
  - CO_9 10: all three guards of Carnius Magius (retail: the one at the place that was rolled).
  - CO_13a 10: Toralf and his five men at any hour (retail: they arrive between 20:00 and 22:00).
  - MS_Summoner: Gavis Velas's two golden saints and ogrim titan at once (retail: three seconds after stage 20), and Gavis himself
    at stage 10, before his brother Ovis is dead.
  - CO_11 60: all three settlers in guard's armour, whoever was hired. CO_12: Baslod without his ten seconds.
  - DA_Mephala 50: Balyn Omavel's body and laid table before the player is back at the shrine.
  - The five Skaal stones and the water stone: the ritual's parts before the stone is touched.
  - Also dropped was a journal test left by an `else` or an earlier `return`. Alusannah (Tribunal) came back at every TR_Assassins
    stage from 80 on, where her script hides her until 100; J'Saddha came back at HH_TwinLamps1 70.
- **Who:** every player on these quests, alone or with friends. 53 actors and objects, shown by 35 scripts.
- **Severity:** medium: the wrong people stand, some of them hostile, and a choice shows as if it had not been made.
- **Fix (OT3-2004):** the scanner now writes `also` on an `Enable`: everything its script asks beside `when`. Not counted are "am I
  hidden", a cell change, menu mode, the player's cell, and the script's own variables while its first run passes them. The server
  makes the `Enable` only when the journal answers all of it. The rest is left to the player's own game, which has been able to report
  it since OT3-723. The two journal tests above are now part of the gate.
  One gap was left by that, for Toralf and his men past stage 10: finding [2587](2587-the-nords-came-while-i-was-away.md).
- **Proof:** `server/test/alsoasked764.test.ts`: the scanner's marks, the rule, a wired case (two players at the stage: no partner
  stands; each gets their own when their game shows one) and the retail list of all of them, which fails when a script is added to it or
  leaves it. All fail without the fix. Server rebuild (it regenerates the tables), no engine rebake. Not run in a browser.
- **Checked, left alone:** a gate that stays open after a later stage hides the actor again (Athelyn Malas from MS_CrimsonPlague 70,
  the ordinator in the basement from 160, Hroldar from CO_2 90). The next write of that quest shows them once more in the server's
  record; the actor's own script hides them again on its next run, as it does in the original.
- **Already wrong on live:** an `enabled` fact stored under the old rule stays until the script or a later stage changes it.
