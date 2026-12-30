# 2820: after a login a cave's map shows every room, also those never entered

- **Where:** `LocalMap` (`openmw/apps/openmw/mwrender/localmap.cpp`), `world.lua`, `server/src/core/maptiles.ts`.
- **What the player notices:** one step into a dungeon, a reload, and the local map shows the whole of it: every room, every dead end, the way to the end. It never shows less than was walked.
- **Who:** everybody, alone or with friends. **Severity:** low (nothing is lost; the map tells what it should not).
- **How to reproduce:** enter a large cave, stay at the entrance, reload the page, open the map.
- **Root cause:** a save game keeps which part of a place's map was walked. Online the record keeps the place's name only, and a named place is opened whole.
- **Fix (OT3-3776), rooms only:** the engine packs what was walked (about 260 bytes for each piece of 8,192 units; by estimate a room has one to a few pieces), the page tells it when the room is
  left and at most twice a minute while the player is in it, the server keeps it beside the painted world map, erased with the character, and gives it back to that character alone.
  Nothing is told until the server's answer is there, or the room of the login, which stands open for that moment, would be told as walked.
- **As before:** a place outside is still opened whole (a cell is what one sees from it anyway); a room walked before this mend stays open whole, since nobody knows how far it was walked;
  a room of more than 64 pieces is not kept and stands open. A page that crashes loses up to half a minute of walking in that room. If something was put far outside a room meanwhile, so that its
  map has another frame, the room of the login stands open until it is entered again.
- **Size:** counted from where things stand in the game files, 9 rooms of 10 are one piece (286 bytes), the largest six. All 1,325 rooms walked are about 430 kB in the database and
  575 kB at a login, in parts behind the join (before the line's own compression); a hundred rooms are about 30 kB. Nothing is added to the character's own record.
- **Going back a version:** the rows lie in the table of the painted world map, which is as it was. An older server hands them to the page among the pictures, and the page drops every
  row whose key is not a place on the grid.
- **Cost:** the room around the player is packed every five seconds (a copy of a few thousand points); one message of about 1 kB when a room is left.
- **Proof:** `maptiles.test.ts` (two tests), Lua runner "finding 2820" (nine checks). The server and Lua halves run and are green; the engine's half has no test, only the syntax check. Not played.
- **Needs:** an engine rebake and the server, together. An old one of either plays as before. Live has the fault. No switch.
