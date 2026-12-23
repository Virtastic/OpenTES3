# 777: the creature an opponent had summoned could not be fought any more

- **Where:** `server/src/core/worldstate.ts` (`summonWorlds`, `refPresentFor`, `reconcileOwnTags`).
- **What:** an NPC in a private fight, or one only a quest's world has (Almalexia), calls up a creature. If something of a quest happened in the
  same cell while it stood (somebody appeared, left, was given something), the server refused every blow, spell and look at it from the player it
  was attacking, and left it out of their next view of the cell. On the sim peer it went on fighting them. A friend who joined in the fight did
  not see it at all, and one who left kept it on the screen.
- **How to reproduce:** fight a sorcerer who summons, and end a quest step in the same room before the creature is gone.
- **Who:** also a player alone. **Severity:** high while it lasts (a summon stands for a minute or so).
- **Root cause:** the creature was filed under the key of the worlds its summoner stood in, and a world gets another key with every quest effect in the
  cell. The simulator follows the summoner's key; the server kept the first one.
- **Fix:** the server also keeps whose worlds those were. They keep the creature under any key, and so does whoever shares their world; it is shown on
  joining and taken away on leaving, as in finding 774.
- **Proof:** `server/test/questmpsummon777.test.ts` (real server, 3 cases; the first two failed for this reason before the fix, the third was
  corrected afterwards and not seen to fail for it), `phasespawn.test.ts`. Server rebuild only. Not run in a browser.

## Later (OT3-3158, 2026-12-23)

A summoned creature that followed the fight over a cell border lost the note of whose it is: its row went to the new cell, the note stayed at the old
one and was swept away, and the server refused the fighter's blows again. The note goes with it now. Found by reading, not in play. Server only;
`questmpsummon777.test.ts`, "crosses a border" (failed before).
