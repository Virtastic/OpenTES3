# 1040: an online browser builds the navigation mesh of everywhere it goes, though it walks nobody

**Where.** `World::init` (the navigator on the web build), `Scene::changeCellGrid` and `changeToInteriorCell`,
`components/detournavigator`; the page's settings layer.

**What the player sees.** The longer and the farther the walk, the more memory the tab holds, and one processor core is
busy most of the way. On a machine with four slow cores and a graphics chip in the same package that core is taken from
the game. The memory is never given back: the engine's heap only grows.

**Who.** Everyone online, on both renderers. Worst on the low tier (8 GB, four cores).

**Severity.** High for the 60-minute session on a small machine, not visible in a short one.

**Cause.** A navigation mesh is for actors that find their own way. Online nobody in the browser does: the sim peer
moves every NPC and creature. The browser still built the mesh around the player, once for every body size it met, on a
background thread, and kept the tiles of the places left behind in a cache of up to 256 MB.

**Measured.** The real navigator (all of `components/detournavigator`, Recast, Detour and Bullet) compiled for the host
with the game's settings, walked one cell at a time from Seyda Neen north over the retail land heights. No buildings, so
a town costs more than this.

| | 1 body size, 24 cells | 3 body sizes, 13 cells |
|---|---|---|
| heap held at the first cell | 6.1 MB | 17.3 MB |
| heap held at the last cell | 45.0 MB | 77.3 MB |
| per cell and body size | 1.7 MB | 1.7 MB |
| processor time per cell and body size (this laptop, loaded) | 5.8 s | - |

The cache counts 1 MB for every 2.4 MB it really holds, so its 256 MB limit is about 600 MB of heap. How many body sizes
a real walk meets was not measured; the peer's and the browser's agents are one per creature size.

**Fix.**
- Engine: `Navigator::setBuilding`. Off, nothing added is taken in and no tile is built; what was in is still removed
  and the meshes are let go. The scene sets it at each change of place from `mwmp/clientnavmesh.hpp`: online it is on
  only in the two rooms of character creation (the prison ship and the census office), which the browser plays itself.
  Single player and the sim peer are unchanged.
- Page: the cache is 32 MB on the low tier and 64 MB on mid (high keeps the engine's 256 MB). In single player that is
  the limit on what a long walk leaves behind; a place walked again is built again in the background.

**After, same walk.** Off: no job, no tile, no heap. Off, on for two cells, off again: the two cells build as before
(942 and 1,743 tiles for three body sizes) and the meshes are gone at the next cell.

**Proof.** `server/test/clientnavmesh.test.ts`, `server/test/webgfxsettings.test.ts`. The host walk above was run by hand
and is not in the suite. Needs an engine rebake for online play; the single-player cache is page only. Not yet seen in a browser.
