# 2003: somebody others had fought never spoke to a bystander again

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`MP_ForcedGreeting`, `reset`), with `server/src/core/quests.ts` (`tellGreeting`).
- **What the player notices:** they watch strangers or a friend fight somebody of the story, and the connection drops for a moment, or the server is
  started again. From then on that NPC does not speak to them by himself any more, and what his script does stands still, until the page is reloaded.
- **Who:** whoever stood by such a fight and lost the line, or played on through a restart of the server. **Severity:** medium (a quest line can wait there; a
  reload mends it, but nobody knows that), rare.
- **Root cause:** a bystander's game is told that the greeting is not theirs, and holds it, and the NPC's script with it (OT3-715, OT3-718, finding 775).
  That it is theirs again is said once, as the fight ends. Said into a dead line it was not heard; a server that was started again knows
  of no fight and never says it. The hold has no end of its own, and a reconnect did not end it either.
- **Fix (OT3-3231):** the server names at each cell it shows whose fights go on. A hold from before the reconnect that it has not named again 15 seconds after the
  first cell it showed in the new session is over, as if the server had said so: the death of somebody who lies there dead is not the bystander's by it (OT3-831).
- **What does not count as time:** the join, however slow, until the first cell has come; and of a frozen page or a laptop that slept one second at most. Else a
  bystander could get a greeting, and its quest stage, that is not theirs. If no cell ever comes the hold ends two minutes after the join.
- **Over a restart (January, OT3-3268):** the server's list of fights was empty after a restart, so a bystander was let go after the 15 seconds and could get the
  greeting of a fight they had only watched. The list is now kept with the cell (who, and when they last struck; six hours, as before) and read again when the
  cell is first asked about. `forcedgreeting.test.ts` ("OT3-3268"), not run yet; not played. What stood there as one group's own copy is not kept over a restart
  by the simulator either; its fight counts again only if the same copy comes back. Peer image.
  - A blow in a cell whose record is not in memory at that moment is not written: that fight is forgotten at a restart, as before.
  - After a rollback to an older image: that build reads the cell's record whole and writes it back whole, so the list stays in it unread (a reset of the cell drops it). Rows older than six hours count for
    nothing when the newer build is back. The older build does not take an erased character off the list; the newer one does at the next erasure only.
- **Not changed:** a fight in another place that goes on is let go too, and told again as soon as the player comes to that place, as for everybody who arrives.
- **Proof:** Lua runner "finding 2003" (seven checks: the end of the hold, the slow join, the frozen page and the join without a cell each fail without their part). Not played. That the server repeats the fights that go on is OT3-715's
  own test (`forcedgreeting.test.ts`).
- **Needs:** an engine rebake (client Lua).
