# 723: the world map forgot the ground you had walked at every login

- **Where:** `openmw/apps/openmw/mwrender/globalmap.cpp` (the overlay), `openmw/files/data/scripts/mp/world.lua`,
  `server/src/core/m7.ts`.
- **What:** the engine paints each exterior cell you enter into the world map, and a save game keeps that picture.
  Online there is no save game. The character's record keeps the names of the explored cells, so the town markers
  and the cleared local map came back after a login, but the painted ground was blank again: after every login,
  reload, crash and update.
- **How to reproduce:** walk through a few exterior cells, look at the world map, reload the page, look again.
- **Who:** everyone, alone or with friends. **Severity:** medium (nothing is lost in the game; the map stops being
  a record of where you have been).
- **Root cause:** never built. A comment at `mp.setMapExplored` said the ground cannot travel without the picture.
- **Fix (OT3-2104):** the picture travels. It is 18 x 18 pixels a cell.
  - Engine: `mp.getWorldMapTile(x, y)` reads one cell of the overlay (nil until it is painted);
    `mp.setWorldMapTiles(list)` paints stored ones back in one pass and leaves cells painted since alone.
  - Client: five seconds or more after a cell is entered its picture goes to the server, once, and again only if it
    looks different. A page that restores a character asks for its pictures once.
  - Server: `core/maptiles.ts` keeps them per character in a new table of `players.db` (`008-map-tiles`, about 650
    bytes a cell), not in the character's document, which is rewritten whole at each save. Only cells the character
    has explored are taken, 4096 at most. They are given back to that character alone and are erased with it.
- **Existing characters:** a cell explored before this fix is painted again the next time it is entered.
- **WebGPU:** the overlay itself was never painted there (OT3-2081). This fix needs that one to show on WebGPU.
- **Proof:** `maptiles.test.ts` (three tests: come back at the next login and to nobody else; junk is refused; a big
  map arrives in parts), all three fail with the server's handler cut out; `erasure-completeness.test.ts` now puts
  a picture in and finds none left; Lua runner "finding 723", 10 checks; the C++ passes the syntax check with both
  compilers. **Not proved:** the painting itself. No engine was built and no browser run; `s1786` is written and
  unrun.
- **Needs:** an engine rebake and a server (peer image) rebuild, together. An old engine with a new server, or the
  other way round, plays as before.
