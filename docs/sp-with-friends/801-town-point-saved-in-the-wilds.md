# 801: the dead came back in the wilds, at a "town" that was not there

- **Where:** `server/src/net/connection.ts` (`noteShrine`, `believedTown`), `server/src/core/doorlinks.ts`
  (`leadsInto`), `server/src/server.ts` (respawn and `/stuck` places).
- **What:** a dead player comes back outside the last temple town they visited. The server took any change from
  outdoors into a town building as walking in by its door, and saved the outdoor spot as the town's.
  - A Recall, an accepted invite, a Follow or a staff move from the wilds into a town building saved the wilds.
    The next death brought the player back there, often to what they had just escaped.
  - A login inside a town building saved the engine's start placeholder, cell 0,0. Finding 402 stops that at its
    source but is not live yet, and the points already saved would have stayed.
  - The wrong point then lasted: walking from building to building keeps the town's outdoor point (OT3-981).
- **Live:** 2026-12-22, one of 14 respawns in the log: "Balmora", sent to cell 0,0. Balmora is around -3,-2.
- **Reproduce:** `server/test/respawntown.test.ts`, "finding 801".
- **Who:** anyone who recalls or is brought into a town building, and anyone who logged in inside one before 402.
  **Severity:** high.
- **Fix:** the outdoor spot is believed only when a door of that cell, or of a cell beside it, leads into the building.
  Otherwise the town's point is where they arrived, inside. A point already saved must stand by a door into
  that town, or it counts as none and the next choice is used. The shrine's outdoor side follows the same rule.
- **Kept:** mod buildings the door table does not know, and a server without the table, work as before.
- **Proof:** In a browser: s2036, passed on `65b8c54f`, 24 December (after a Recall into a town building). `respawntown.test.ts`: 2 of the 3 new tests failed before, all pass after. On the retail door table all
  247 doors into those towns are believed, and Balmora at 0,0 is refused. Server rebuild only. OT3-2072.
