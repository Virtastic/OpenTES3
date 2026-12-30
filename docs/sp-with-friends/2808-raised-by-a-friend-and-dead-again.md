# 2808: raised by a friend's healing, and dead again at once

- **Where:** `DeathWait.cancel` and `onDeathReport` (`server/src/core/deathwait.ts`).
- **What:** a party member's healing spell ends the wait and raises the fallen where they lie. The page repeats its death report every 5 seconds until it hears of that. One that
  is on its way in that moment found no wait and no respawn it belonged to, and the record still at 0 health: a new death. "You have died" again over somebody who stands,
  a minute without moving, then the town.
- **Who:** the raised one, in as many heals out of a hundred as the line is long out of 5 seconds: 2 at 100 ms, 6 at 300 ms. **Severity:** medium. Live has it, by reading.
- **Mend (OT3-3769):** the raising is remembered with the number of the death, like a respawn (2807): a report of the same death within 3 seconds says nothing, a later one means the
  body lies on, and it is raised once more, there. The next death has another number.
- **Proof:** `server/test/racedreport2807.test.ts`. Not run, not played. **Needs:** the server only. No switch.
