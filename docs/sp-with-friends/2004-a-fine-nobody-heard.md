# 2004: a fine paid while the simulator was away ended no fight

- **Where:** `server/src/core/worldstate.ts` (`replayFights`, `fightClaim`, `finePaid`), `server/src/core/quests.ts` (`crimeCleared`).
- **What the player notices:** somebody who saw their crime is fighting them, the simulator goes down, and they pay a guard while it is away. When it is back, the
  witness goes on fighting them, and no further fine is about that fight.
- **Who:** whoever pays a fine in the time between two simulators. **Severity:** medium, rare.
- **Root cause:** that a fine is paid is said once, to the simulators that are up. The server keeps who was fighting whom when one goes down and tells the
  next (finding 863), and marks the fight as one about a crime only while the player still owes. After the payment it was told as a fight about nothing.
- **Fix (OT3-3265):** with the payment the server forgets that player's fights whose simulator is gone. One that is up ends them itself, as before. A fight that a
  quest's script ordered against the player stays (finding 1378). A guard still on the way to an arrest was right already: that chase is not told again once nothing is owed.
- **Not covered:** a simulator that has died without the server having noticed yet hears the payment for the last time, and the fight is told again.
- **When finding 2140 (OT3-3267) is merged:** it lets a word about a new fight wait at the server for the next simulator, and drops it when the fine was paid
  meanwhile. Checked together in January, by reading: they do not touch each other.
- **A choice:** a fight that began for another reason, a blow of the player's own for one, ends with the payment too. The server does not know why a fight began; a payment
  after the return of the simulator does the same.
- **Proof:** `server/test/peerfights.test.ts`, "a fine paid while no simulator is up" (real server, model of the page and the simulator): without the fix two witnesses
  are told to fight on. Not played.
- **Needs:** a server build.
