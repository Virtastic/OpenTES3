# 2651: signed out at night beside Rolf, back by day, and the Ristaag was lost

- **Where:** `server/tools/scan-quests.mjs` (`menuLocals`, now also `hourLocals`; the table `menu-locals.json`). Bloodmoon, the Skaal's hunt (`BM_BearHunt1`), Rolf Long-Tooth's `rolfScript`.
- **Seen:** not in a run; found by reading while finding 2650 was mended.
- **What:** the script keeps "it was night" (`rolftime`). By day with that number at 1, and the hunt between stage 25 and 99, it writes 105: "The Ristaag has failed". The page files the number and gets it
  back at the login. The clock runs on while a player is signed out, so a night that was filed is over by day at most logins.
- **How to reproduce:** take the hunt at night, sign out in the cell where Rolf stands, sign in when it is between 6 and 21 on your clock. The first frame writes 105.
- **Who:** everybody in the hunt, alone too, with script classes on: live since the Christmas release. Before it nobody filed the number.
- **Severity:** medium. The hunt and its reward are lost: Korst teaches Summon Bear only at 100. The main quest goes on: at 105 he sends the player to Castle Karstaag all the same.

| Case | The original | Before | Now |
|---|---|---|---|
| The player waits, rests or plays on until morning near Rolf | lost | lost | lost |
| Leaves him by night and comes back by day, without signing out | lost | lost | lost |
| Signs out at night, comes back by day | a save keeps the hour: not lost | lost | not lost; the next night counts again |
| Reloads the page at dawn | not lost | lost if six o'clock passed meanwhile | not lost |
| A friend rests or their morning comes | - | not lost since 1290 | the same |

- **Fix (OT3-3583):** a number of which every write stands right under a question about the hour, both to 0 and to more, only says which half of the day it was. It goes the way of an open question's
  number (finding 171): not filed, and not given back when an older record holds it. The script finds the hour again in its first frame. By a count over the three files it is Rolf's number alone.
  The table names the cell the files put him in, the page the one he stands in, and after his first walk (about stages 30 to 45) that is the next one: where the cell has no row, the reference alone is
  looked up (found by the second reader). No reference stands in the table under two cells.
- **Left:** a computer that slept with the page open, and a page that goes on after its line was down for hours: the engine kept the number itself, and its clock jumps to the world's. Who has 105 already keeps it.
- **Other scripts that hold a number against the clock:** all of those that read the hour or the calendar were looked at once more for what an absence costs. One more was wrong: [2652](2652-five-hours-ran-on-while-signed-out.md).
  The Ring of Hircine lets its wolf go at its own hour, by whichever clock: up to a day of the game later after an absence, instead of six hours; nothing is lost. The rest is in the table of
  [748](748-days-pass-while-logged-out.md).
- **Proof:** `server/test/nightbeside2651.test.ts` (real server; the game's own script), `menuwaits.test.ts` (the rule; the three files). **Written, not run.** Not played.
- **Needs:** the simulator image (server and tables). No engine rebake.
