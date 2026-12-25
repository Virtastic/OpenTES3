# 1432: Ranes Ienith killed, and the writ on the brothers never complete, because the killer left within four seconds

- **Where:** `server/src/core/deathscene.ts`, `worldstate.ts` (`restoreOwedSpawns`), `stuckrepair.ts`.
- **What:** finding 1430 for an actor who stands nowhere in the game files. Ranes is placed by the script on Navil Ienith (finding 481). The
  script on Ranes writes MT_WritNavil 80 or 90, and it reads the death only when the animation has ended. Whoever had left by then had the
  kill counted, was owed nothing more and stood at 75 or 85: "Both Navil and Ranes must be executed." The writ, and the Morag Tong line
  after it, could not go on. There is no body to stand up as in 1430: it goes with its owner.
- **Who:** anybody who leaves quickly after the second brother. Rare. **Severity:** high for the one it hits.
- **Fix:** the death is filed under the record's name, and while it is open Ranes stays owed. When the character is back at the place, the body
  that still lies there is taken away and Ranes is placed anew, alive, and has to be killed once more. That is not what the original
  does (the body would lie there and the script read it), but nothing else brings the script to run. A stage that arrives, or a body seen
  to the end, closes it; so does a quest that is past the stage or was never begun (the script would write nothing).
- **The same rule covers** the other script-placed targets whose own script writes a stage (`db_assassin*`, TR_DBAttack 10). TG_KillIenith 100 asks
  only for the count and never needed it.
- **Characters stuck from before:** at the sign-in, when both brothers are counted dead and the writ stands at 75 or 85, Ranes is owed again.
- **Proof:** `server/test/owedspawn.test.ts` (a logout, a door; a stage or a body seen to the end), `stuckrepair942.test.ts`. The first fails
  without the fix. Not played in a browser.
- **Needs:** a server rebuild. **Ticket:** OT3-2664.
