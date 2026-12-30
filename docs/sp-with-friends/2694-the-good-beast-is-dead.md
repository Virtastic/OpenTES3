# 2694: the Good Beast dies, and one stone of six is never counted

- **Where:** the ritual of the beasts in Bloodmoon's main quest (`BM_Beasts` 10 to 50, `BM_Stones`); `server/src/core/stuckrepair.ts` (`RITUALS`). Ticket OT3-3708.
- **What happens:** the wounded bear dies before he has reached his stone, by a stray blow, a spell meant for the rieklings, or a friend's hand
  ([2332](2332-who-must-live-dies-by-a-friends-hand.md)). His script writes 105, "failed". The stone never answers, `stones` stays one short of six, `BM_Stones` 80 does not come,
  and the Skaal give no further task.
- **In the original** it is the same, but there one loads a saved game. Here there is none.
- **Who:** whoever loses the bear. He has 900 health and his enemies hit softly, so it is rare. **Severity:** low, because of the next line.
- **What saves the player:** the repair at the login (finding [465](465-skaal-stones-never-counted.md)) counts a ritual at 100 *or above* as done, so 105 counts too. After the next login any of the
  six stones writes 80 when the player stands by it. The live version has this.
- **What was wrong:** nobody had meant it. The comment beside it said that only a stone ends a ritual, and no test held 105. Who tidied that up would have shut the main quest for these characters.
- **Mend:** the comment says it is on purpose, a test holds it, and the staff table has a row: sign out and in, then go to a stone.
- **Left as it is:** it is not counted at once. Until the next login the player is told nothing, as in the original.
- **Others of this kind:** looked for in both main quests with the server's list of deaths that write a stage. Krish ([2212](2212-krish-is-killed-and-the-castle-stays-shut.md)) and the bear are the only two whose death shuts the line for somebody
  who struck nobody. For Rigmor, Urvel Dulni, Aesliip, Carius and Heart-Fang on the hunt the game has a line or a stage for their death.
- **Proof:** `server/test/stuckrepair942.test.ts`, "finding 2694"; red if the rule becomes "= 100". Green. Not played.
