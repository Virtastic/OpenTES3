# 2528: whoever a script had just placed was lost when the server stopped or died

- **Where:** `server/src/core/worldstate.ts` (`notePrivateAsk`, `keepAsk`, `askOnceMore`, `askStands`), `PlayerDoc.spawnAsks`.
- **Seen:** not in a run; found by reading what a restart of the server loses (OT3-3515).
- **What the player sees:** in the Tombs of Skaalara (`BM_Ceremony2`), or hunted by the trackers (`BM_BearHunt2`), the server restarts. Afterwards every hunter in sight is dead, and the hunt never ends.
- **Root cause:** the script adds one to `huntercount` as it asks for a hunter (every 18 s), and the page's word is acknowledged once the character's record is written. The hunter was not on disk by then:
  - *an ask the simulator had not named yet* (0.5 to 2 s, longer while the simulator is away: 889) was in memory only. Lost at every stop, also an orderly one.
  - *a hunter that stood already* is a row of his cell, and cells are written every 45 s. Lost when the server is killed.
  The same for Ranes Ienith, whom Navil's script places once (`MT_WritNavil`, `TG_KillIenith`): 481 owes her to the character only from the moment she is named.
- **Who:** everybody in such a hunt, alone too. **Severity:** high for whoever it hits, rare: the quest stops for good.

## Fix

- An ask for somebody a quest counts is on the asker's record until the simulator has named the body **and** the body's cell is written, which now happens at once. A write that fails is tried again every pass, and the ask stays until it has worked.
- After a restart the server asks for him again when the character is back in sight of the place. A row that carries the ask's mark shows that he stood already; then nobody is asked for.
- A target a quest needs dead (481) is owed from the ask on.

## Not covered

- Whoever is neither counted nor needed dead (an ambusher, a sleeper): as before, not asked for again. His row is on disk at once too.
- The server dies in the milliseconds between the simulator's naming and the write, or the ask runs out because no simulator came for 15 minutes (889): as before.
- One ask for several bodies: the first was named and killed, the second not named yet, and the server is killed. Then one too many is asked for.

## Proof

`huntsurvivespeer.test.ts` ("2528", three) and `owedspawn.test.ts` ("2528"). Not run, not played. Server rebuild.
