# 1435: A bandit who went for your companion first fought you too, and your game did not know

- **Where:** `openmw/files/data/scripts/mp/companion.lua` (the fight report), `actors.lua` (`noteCombat`, `MP_ActorAI`), `server/src/core/worldstate.ts`
  (`npcBusyFor`, `combatOf`).
- **What:** an actor keeps a list of everybody it fights and strikes at one of them. The simulator said only that one. Somebody who went for a
  companion, a summon or a friend first, with the player next on the list, was in no fight with that player as far as page and server knew.
- **What it allowed:** in the middle of the fight the player could brew, repair, read a scroll they carry and open a sneaked pocket, which the
  original refuses. With a companion or a summon as the first foe the server also granted a talk with the attacker and told it to stand still.
  Rest was refused all the same, since that also asks who is hostile. Battle music played: any fight near does.
- **Since when:** for whoever is provoked, always. For whoever attacks on sight (Fight 90) the page's own check used to cover it; finding 1433
  took that away, so without this fix 1433 would have made it worse.
- **Who:** anybody with a companion, a summon or a friend. **Severity:** medium.
- **How it was found:** by reading, asked for by the coordinator after 1433. Not seen in a run.
- **Fix:** the report names the other players too (`also`). The page puts the fight with its own player on the copy, and the server refuses the talk
  ("busy_combat") as for the first foe. A friend's talk with somebody who fights only you goes on as before (finding 904).
- **Left as it is:** the simulator looks once a second. In that first second, and the way to the page, the copy counts as calm.
- **Proof:** `server/test/secondfoe1435.test.ts` (the shared actor and a private copy; both fail without the fix) and the Lua runner's "finding 1435"
  checks. Not seen in a browser.
- **Needs:** client Lua (engine rebake), peer and server rebuild. **Ticket:** OT3-2686.
