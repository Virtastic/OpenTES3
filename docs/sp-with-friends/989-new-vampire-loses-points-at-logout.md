# 989: a new vampire who left within a minute lost skill points for good

| | |
|---|---|
| Area | vampirism, progression, logout, reload |
| Severity | high: rare, but the points never come back, and the cure takes the same points off again |
| Who | whoever logs out, reloads, loses the connection or meets a server restart in the first 70 seconds as a vampire |
| Ticket | OT3-2312 |

**Where.** `server/src/core/playerstate.ts` (`handleNumberMap`, `settlePendingStats`, `noteAbilitiesLearned`).

**What.** A clan's change gives +20 to three or four attributes and +30 to +50 to about ten skills, in one step. The
server stored the new spells at once, but the new numbers only 15 points at a time and half a point a second after
that. Whoever left before the rest was in the record came back with less: up to 15 points gone from each skill, 35
from one that two of the clan's abilities raise.

**How to reproduce.** Become a vampire of clan Aundae with Mysticism 40. It reads 90. Reload at once: it reads 55. After
the cure it reads 5, not 40.

**Root cause.** The pacing exists so that a forged number climbs slowly. It treated an ability's points like a gain.
But the next login relies on the record holding both or neither: it takes the abilities' whole points off the stored
numbers and lets the abilities bring them again (`identity.abilityRestoreShift`, finding 063).

**Fix.** The points of an ability that was just learned are stored at once, up to the ability's own size, whichever of
the two messages comes first. Each ability pays once a session. Everything above that is paced as before.

**Proof.** `server/test/abilitypoints989.test.ts`: both orders, the limit and a real connection closed right after the
change. All failed before and pass after. Not run in a browser.

Needs a server rebuild. Characters who already lost points this way are not
repaired: the record cannot say how many were lost (finding 1260). Staff steps: `docs/PLAYTEST-OPS.md`.
