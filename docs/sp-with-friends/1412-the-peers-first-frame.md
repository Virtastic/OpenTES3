# 1412: After a restart of the sim peer a room's scripts ran from nothing, over what the world remembered

**Where:** the sim peer: `mwworld/scene.cpp` (loadCell), `engine.cpp` (executeLocalScripts), `scripts/mp/objects.lua`.

**What the player sees:** after a deploy, a crash or a restart of the simulation, a room is as the game files have it for its first
moments, and its scripts act on that: a scene begins again, a door is locked again, somebody is hidden or shown who should
not be. A crypt or a vault with nobody alive in it stayed that way until somebody came in.

**Root cause:** the peer loads a room as the game files have it and gets the world's record of it a moment later. Its scripts did
not wait. The record it asked for with the grant could also arrive before a slow room was loaded, and what it says about
things that are not there is dropped. The second request was made by the first living actor of the room, so a room without
one never made it.

**Who:** whoever is inside when the simulation starts again, and whoever comes into a room it loads. 22 of the 126 placed scripts
that run on the peer repeat something from nothing (read from their text, not seen in play).

**Severity:** high.

**Fix:** the peer asks for the record of every cell it has just loaded, and the scripts of that cell wait until it is applied. No
record is worth a world that stands still: a cell waits ten seconds at most after it has asked, sixty if it never could.

**Kept:** clients are not touched. Actors, fights and physics do not wait, only local scripts. Global scripts do not wait.

**Proof:** `server/test/roomentry729.test.ts` compiles `awaitedrecord.hpp` and plays the waiting; it also pins where the engine
asks. The Lua runner plays the requests and the word that a record is applied. No built peer has run it.

**Needs:** peer image rebuild (peer C++ and Lua).

**Plane:** OT3-2637
