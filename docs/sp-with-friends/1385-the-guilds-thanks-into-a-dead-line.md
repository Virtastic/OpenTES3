# 1385: two friends in one guild, one on a dead line: the reputation or rank of the other's contract was gone

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`restoreStanding`, `MP_FactionUpdate`, `reset`); new
  `server/src/core/standinggifts.ts`, `quests.ts` (`creditStanding`, `faction`).
- **What the player notices:** both friends are in the Fighters Guild. One's connection stalls; in those seconds the other hands in the
  contract they share, and the first hands in one of their own. After the reconnect the first has the reputation for their own
  and none for the shared one, or is a rank short. The quest is done, so nobody gives it again.
- **Who:** friends in one guild, on a bad connection. **Severity:** medium, uncommon. Not looked for in the live log.
- **Root cause:** a credit is told once. On a live line the page lays it on what it has ([1282](1282-two-hand-ins-at-once-one-reward-lost.md)). Into a dead
  line it is in the record only, and a page with a faction change the server has not heard keeps its own numbers over the
  record's, then says them over the record's, as totals. The same on a page reloaded on the dead line.
- **Fix (OT3-2643):** every credit has a name, and the record lists them until the page has been heard ten seconds later. A page whose own
  numbers stand lays on the ones it has not had, once, and says the sum. Its reports name the credits they have in, so a
  reloaded page knows. None for a step the player took themselves meanwhile. The server takes a rank for honest that is its
  own rank and a named credit, once per credit.
- **Also:** a promotion of the last second before the drop was noticed had not been looked at, and the record took it back. It
  is looked at when the line goes.
- **Proof:** `deadstanding1385.test.ts` on the wire and Lua runner, "finding 1385" (both red before). Not played.
- **Needs:** an engine rebake and a server rebuild; either half alone behaves as before.
