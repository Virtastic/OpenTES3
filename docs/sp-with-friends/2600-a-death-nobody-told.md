# 2600: a death that nobody told was none at the next login

- **Where:** `server/src/core/deathwait.ts` (`noteHealth`, `tellUntold`, `adoptResumed`), `playerstate.ts` (`handleAvatarStatsBatch`), `server.ts`, `connection.ts` (`handleReady`), `PlayerDoc.deathWait`.
- **Seen:** not in a run; found by reading what a dropped line loses (OT3-3518).
- **What the player sees:** they fall while the line is silent, and stand again after the reconnect at a tenth of their health, where they fell, with no word of a death.
- **Root cause:** a death begins with the page's word (`PlayerDeath`). A page that heard nothing says nothing, and the join only goes on with a wait that is stored. `combatlinger.ts` has promised the normal death at the next join all along.
- **Who:** everybody, alone too. **Severity:** medium, rare.

## Fix

- When the simulator reports that a living character has fallen, the server stores the death wait at that moment, marked `untold`. This holds for a connected character and for the body that stays behind for some seconds.
- The page's `PlayerDeath` takes the mark away and is the death it always was, with a whole minute from the report.
- If nobody has said it by the next join, the join does what a `PlayerDeath` does, once: the line for the others, the wait, the respawn. The minute runs from the fall, as with every stored wait. A trade that was kept over the drop ends as at any death, and a duel counts as decided.
- Health above 0 in the record takes an untold wait away.
- A fall counts only from a body the simulator has reported alive since the last respawn. A body it builds late, after the respawn, comes out dead from the sheet of the join; that is the death already waited out, not a second one (722). Such a body does not stay behind either when the page closes.

## What it does not touch

- **0 health on a record is never by itself a death.** Records that stood at 0 before this version have no stored wait: they come back at a tenth of their health, as before, without a wait and without a line.
- **A restart of the server** with somebody at 0: the stored wait is on disk at the moment of the fall, told or not.
- **A death said again** by the same page: during the wait it is told the time left; after the respawn of a resumed wait its first word is the old death (722), now also when the page gives the body it lays down a new number. A fall the simulator has seen since is a new one.
- **`[rules] downed`** (off): whoever is down keeps the rules of `downed.ts`; an untold death there is the plain respawn it has for somebody who arrives dead. A server that is killed while somebody is down still forgets the down.
- **Jail:** a sentence is served in the page at once and leaves nothing on the server that a death would have to end.
- **The killer:** a death told at the join names nobody.
- **A duel** lost by the body left behind, after the line had closed, still ends as "left".
- **An older server after a rollback** goes on with the wait and does not say the line.

## The line for whoever stands there (28 December)

- **Seen:** s2394, 260002: A was killed after the page had closed, logged in 17 s later and took the death; B in the same room never read that A had fallen. The part with the silent line held.
- **Root cause:** the death is told inside the join, 80 ms before the page names its cell. `respawn.ts` looked for the people in the cell of the fallen and had none.
- **Fix:** `cellOfFall` (`server.ts`, `plugins/api.ts`): the cell of the session, or else the one the record was left in. Who is elsewhere still reads nothing. Server only.

## Proof

- `server/test/untolddeath2600.test.ts`: silent line, body left behind, restart in between, an old record at 0, the word said again, a body built dead after the respawn, and the line for the room (red without the mend). One line in `combatlinger.test.ts`.
- s2394 on 28 December, server of c340b05443: 260001 PASS, 260003 PASS, 260002 FAIL by the missing line only. To be played again on a server image with this mend.
