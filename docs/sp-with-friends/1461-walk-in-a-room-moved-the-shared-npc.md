# 1461: A quest's walk inside a room moved the shared NPC for everybody

**Where:** `server/src/core/worldstate.ts`, the check of a walk (finding 1360).

**What the player sees:** somebody else's quest sends an NPC across the room, and he walks on your screen as well: Mehra Milo in the
Library of Vivec, Taren Andoren in Godsreach, the people of the Mournhold throne room.

**Root cause:** a walk that leaves the cell moves the shared NPC, a walk inside it only your own copy. `parseExterior` answers `null` for a
room, and the check compared with `undefined`. So a room was measured as a square of the map, and every target with a negative x or y "left" it.

**Who:** every stranger in the room, script classes on or off. With classes on, a script's own order goes another way and
was right; a walk ordered in talk was wrong in both. Never live: it came in with finding 1360 on 2026-12-22.

**Severity:** medium.

**Fix:** a room has no neighbours, whatever the sign of its coordinates.

**Proof:** `server/test/scriptwalksoff1461.test.ts`: Taren Andoren, the throne room, Mehra Milo with classes off and on fail without
the fix. The other tests of the file show that walks ordered by a script work with classes off (Uryn in CO_6 and CO_6a, Urvel Dulni,
the hunters of the Ristaag).

**The same slip elsewhere:** the cause of a position claim (`positionCause`) took a room for map square 0,0, so an NPC put out of a room within
two cells of the middle of the map needed no script that moves people. No player sees it: the check only logs on the live server, and it
was too lenient, not too strict. Corrected, `positioncauseroom.test.ts`.

**Needs:** server rebuild.

**Plane:** OT3-2668
