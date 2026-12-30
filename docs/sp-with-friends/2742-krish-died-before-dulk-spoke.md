# 2742: Krish died before Dulk had spoken, and the werewolf's siege of the castle never ends

- **Where:** `needed` of `server/src/phase/respawndead.ts`, set up in `server/src/server.ts` (finding [2212](2212-krish-is-killed-and-the-castle-stays-shut.md)); `server/src/core/stuckrepair.ts`.
- **State:** mended on its own branch for after 1 January (OT3-3705); written, not run, not played. The live release has the fault, by reading.
- **What happens:** Dulk sends the werewolf to kill the eight ice trolls and Krish (`BM_FrostGiant2` 50). The quest goes on (70) when nine deaths are counted. The trolls' script counts at any stage. Krish's counts only while
  the character stands at exactly 50. Whoever has him dead from before that stays at eight, and Krish does not come back. 70 never comes, nor the dream after it (100), nor Hircine's hunt.
- **How to reproduce:** as a werewolf at `BM_FrostGiant2` 10 go to the caverns first and kill Krish, then see Dulk, then kill the trolls. Or: two werewolves in a party, one of them a dream behind (not at 10 yet); the one who is ahead
  kills Krish with the other beside them; the other has the dream later.
- **Who:** werewolves on Bloodmoon's main quest, alone or with a friend. **Severity:** high for that character, rare.
- **Why:** finding 2212 gives Krish back after two game hours, but not to a werewolf, "who has to kill him". It did not ask whether his death had been counted. In the original one loads a saved game; here is none.
- **Fix:** from 10 until 70 a werewolf has him back by the same rule, for as long as his death was never counted. The record shows it: a troll adds one to `TrollsDead` and to `KrishCount`, Krish to `KrishCount` alone, so he is missing while
  that is not the larger of the two. It is asked again when the two hours are over, because the page's count can come a moment after the death. He does not walk with a werewolf.
- **Who is stuck already** is freed too: it is asked of everybody in the game, however old the death is. Two game hours (four real minutes) after the login Krish stands in the caverns again; his death is then the ninth. Who has
  killed all eight trolls and is short of their count as well (finding [1553](1553-characters-short-of-a-count.md)) gets both counts put to eight at the login.
- **Until then, staff:** `/quest set <player> BM_FrostGiant2 70 live`. At the next change into a wolf the dream comes and writes 100. A row in [PLAYTEST-OPS](../PLAYTEST-OPS.md) says so.
- **Not called back** with BM_FrostGiant1 at 75 or more: there his script counts nothing for a werewolf, in the original too, so he would come back every two hours for nothing. Whoever is a werewolf at that stage can end the wolf's way only with staff (the row above).
- **Is it the only one?** Every script of the three games was searched by machine for a death that counts, or writes a stage, only at one exact stage of a quest:

| Who | Counts or writes | At exactly | |
|---|---|---|---|
| Krish | `KrishCount` | BM_FrostGiant2 50 | this finding |
| the vampires of the three clans | `VampKills` | VA_VampHunter 90, VA_VampCountess 50, VA_VampAmulet 30 | they come back after 72 hours and can be killed again |
| Carnius, Toralf, Alfbrand and four more of the colony; Staada | their quest's next stage | CO_13 40, CO_13a 30 or 40, DA_Azura 10 | a friend who is not there yet keeps them (findings 1181 and 1286): the table names the stage from which their death counts |
| the clans' cattle; Nevrasa Dralor; the Dark Brotherhood's assassin | a loss, or the first stage | their own | nothing waits for it |

  The hunters, the trackers, the smugglers, the werewolves of the Skaal's siege, the Tribunal's assassins and the atronachs count at every stage in which they stand there.
- **Who writes the 70** when all eight trolls have been dead for long: their own scripts, on their hidden bodies. The engine takes the script of every object in the cell, hidden ones too (`LocalScripts::addCell`, `executeLocalScripts`:
  only deleted ones are left out), and the troll's script asks for the count before anything else. By reading. In case it does not come all the same (a page closed in that moment, or a count that went past nine, which the script never
  takes): whoever has nine or more counted and stands at 50 is put to 70 at the next login.
- **Proof:** `krishback2212.test.ts`, two tests "2742" (which deaths were never counted; stuck since before the mend, over a login, and dead for good once he is counted); `lostscript1550.test.ts`, "finding 2742" (the counts, and the 70 at the login). Written, not run.
- **Needs:** server image. No new tables, no engine rebake. **Ticket:** OT3-3705.
