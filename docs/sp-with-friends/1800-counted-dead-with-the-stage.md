# 1800: a friend credited "the Orcs are gone" was sent out to kill them again

- **Where:** `creditParty` in `server/src/core/quests.ts`; `stageFell` in `server/tools/scan-quests.mjs` (`fell` in `phase-quests.json`).
- **What:** in FG_AlofsFarm one kills the Orcs' chief, tells the farmer (50) and is paid by Eydis (100). The farmer's line and hers both ask only
  whether that Orc is dead. A friend who waited at the farm was credited 50, with the story behind it but not the kill count that stage rests on.
- **What the player sees:** the journal says the Orcs are dealt with. Eydis gives the friend the order again instead of the pay, and the
  chief stands in the shrine for them once more. Quest and pay can still be had, by killing him a second time.
- **How to reproduce:** two friends in a party, both on the order. One goes into the shrine alone; both stand at the farm for the report; the
  friend goes to Eydis alone, or first.
- **Who:** a credited friend who was not at the kill, in a quest where two lines in a row count the same dead. **Severity:** medium.
  Not caused by script classes.
- **How it was found:** a lone character and two friends played the same 114 quest steps on the real server (retail tables, script classes on, no
  engine and no browser), in random order, with reloads.
- **Fix:** the scanner names, for every stage, whom all its lines ask to be dead and how many, when a later line of the same quest counts them
  again. The credited friend's own count is raised to that number, never lowered, and their page is told. The retail data has 23
  such stages in 17 quests, among them FG_DissaplaMine 55, FG_CorprusStalker 89 and 90, FG_KillCronies 40 and 60, HH_Retaliation, HH_Odirniran,
  HH_EggMine 100, MG_Apprentice 20, MT_DB_Contact 60, EB_Pest 30 and TR_ShrineDead.
- **Left as it is:** a count that only another quest asks for (Hard-Heart for the other guild) stays with whoever was at the kill.
- **Proof:** `fell1800.test.ts` (made-up lines, and the retail masters: the friend's count, the count of one who had more, the message to the page).
- **Ships with:** a peer image build (tables and server). No engine rebake. OT3-2992.
