# 2538: a caravaner nobody had fought was away for up to three days

- **Where:** `server/src/core/worldstate.ts` (`actorDeath`: `peaceful`).
- **What a player notices:** the caravaner, the boatman or the smith of a town is dead, and stays so for everybody for up to 72 game hours: 2.4 real hours, less
  in a busy place. There is no saved game to load here.
- **Who:** everybody who wants to travel or trade there. **Severity:** medium, and rare: no player's blow can do it (that makes a private copy), only a
  creature's spell, a guard's blow gone wrong, a fall or deep water. No player has reported it.
- **How it was found:** by reading, for OT3-3407. It is a point [2263](2263-a-quest-person-died-and-nobody-had-fought.md) had left for January.
- **Root cause:** whoever has no Respawn flag and no part in a quest counted as an open-world mob, like a bandit in a cave. For a bandit the long time is right.
- **Fix:** somebody who does not attack on sight (Fight under 80, as the simulator reports it for every person) and whom no player is known to have fought stands up
  again after two game hours, four real minutes, as a quest's person does. Nobody has them dead as a lasting fact: that was so before.
- **Left alone:** whoever attacks on sight; whoever a player did fight; creatures, whose Fight the simulator does not report (a pack guar keeps the long time); guards
  and others who respawn by their own flag.
- **Proof:** `respawnpace-wired.test.ts`, the case of finding 2538: written, **not run**. Not played.
- **Needs:** peer image. **Ticket:** OT3-3407.
