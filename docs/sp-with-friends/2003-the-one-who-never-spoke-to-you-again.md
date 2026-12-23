# 2003: somebody others had fought never spoke to a bystander again

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`MP_ForcedGreeting`, `reset`), with `server/src/core/quests.ts` (`tellGreeting`).
- **What the player notices:** they watch strangers or a friend fight somebody of the story, and the connection drops for a moment, or the server is
  started again. From then on that NPC does not speak to them by himself any more, and what his script does stands still, until the page is reloaded.
- **Who:** whoever stood by such a fight and lost the line, or played on through a restart of the server. **Severity:** medium (a quest line can wait there; a
  reload mends it, but nobody knows that), rare.
- **Root cause:** a bystander's game is told that the greeting is not theirs, and holds it, and the NPC's script with it (OT3-715, OT3-718, finding 775).
  That it is theirs again is said once, as the fight ends. Said into a dead line it was not heard; a server that was started again knows
  of no fight and never says it. The hold has no end of its own, and a reconnect did not end it either.
- **Fix (OT3-3231):** the server names at each cell it shows whose fights go on. A hold from before the reconnect that it has not named again 15 seconds after it
  is over, as if the server had said so: the death of somebody who lies there dead is not the bystander's by it (OT3-831).
- **Not changed:** a fight in another place that goes on is let go too, and told again as soon as the player comes to that place, as for everybody who arrives.
- **Proof:** Lua runner "finding 2003" (four checks, the third fails without the fix). Not played. That the server repeats the fights that go on is OT3-715's
  own test (`forcedgreeting.test.ts`).
- **Needs:** an engine rebake (client Lua).
