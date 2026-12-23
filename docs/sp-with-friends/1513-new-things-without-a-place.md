# 1513: what is new in the world was not checked for a place that is not a number

- **Where:** `mwworld/scene.cpp` `addObject`, `mwworld/worldimp.cpp`, `mwworld/projectilemanager.cpp`, `mwlua/objectbindings.cpp`
  (`teleport`), `mwrender/localmap.cpp`.
- **What the player would see:** as in [1511](1511-blood-of-a-hidden-friend-froze-the-page.md), the picture stops for good. **Not seen**: found
  by reading everything that takes a place or a size from a body and hands it on.
- **Who:** everybody who has that thing in a loaded cell. A thing that is put down is saved, so it would come back. **Severity:** medium.
- **Root cause:** [1398](1398-view-not-a-number-freezes-the-page.md) guards moves and turns, 1511 effects. A new object, a changed size and a
  shot go into the scene by other ways, and one of them far enough outside makes the whole scene infinite.
- **Fix (OT3-2736, engine rebake and peer):**
  - nothing is drawn, or given a body, without a real place and size; the cell goes on loading without it, and the log names it;
  - a thing that is put down, dropped or moved by a script to such a place is refused before it is taken from where it is;
  - `setScale` to such a size changes nothing; a shot from or along such numbers does not fly;
  - the map of a room is made of one picture for each 8,192 units of its width, all at once: past 256 of them there is no map.
- **Proof:** `notinworld1513.test.ts` (source rules), syntax gate. Not run in an engine.

## What was read

| who asks | when the body is hidden, not loaded or without a model | mended |
|---|---|---|
| `getBoundingBox` in scripts: `puppet.lua` only; no script of OpenMW's own | was the empty box | 1511 |
| `spawnEffect`, `world.vfx.spawn`, area effects of spells | the place goes through `EffectManager::addEffect` | 1511 |
| effects and glows on a body (`Animation::addEffect`), effects of a cast | scaled by the size of its collision body, 0 when it has none: then at least 1 | not needed |
| place of a bone: voices, head tracking, thrown weapons, arrows, the camera | a hidden body keeps its place: the walk up to the root ignores the mask (OSG `CollectParentPaths`); no bone: the feet, or nothing is done | not needed |
| spells a player, an NPC or a thing casts at a distance | from its own place and collision height | 1513 (`canFly`) |
| another player's shot | the server and `combat.lua` check numbers and distance, the binding too | 1513 (`canFly`) as the last door |
| things dropped, placed, summoned, put down by scripts | from the player's or summoner's own place, or where a ray hit | 1513 |
| the middle of a dropped thing (`initObjectInCell`), the label over a thing, `World::getHalfExtents` | ask `valid()` first | not needed |
| the map of a room, the outdoor map | the room: asks `valid()`, but not how wide; outdoors: a bad camera is refused (1398) | 1513 for the room |
| nameplates, `scriptfx.lua`, sounds at a place or on a body | the body's own place, no size; the sound output refuses what is not finite (emscripten's OpenAL) | not needed |
| lights | by the bounds of what is drawn; an empty one meets no light | not needed |
| the peer (`avatar.lua` floors, `actors.lua`) | rays from places the server has checked | not needed |
| sent to the server | no size of a body is sent; places are checked there (`connection.ts`, `worldstate.ts`, `combat.ts`) | not needed |
