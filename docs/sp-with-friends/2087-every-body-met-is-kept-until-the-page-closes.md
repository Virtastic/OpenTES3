# 2087: every other player who comes into view leaves about 20 kB behind until the page closes

- **Where:** engine, `World::deleteObject` (`openmw/apps/openmw/mwworld/worldimp.cpp`), `ContainerStore::clear`. **Ticket:** OT3-3182. **Status:** open, by reading only.
- **What:** OpenMW deletes an object by setting its count to 0. The object, its own data (statistics, spells, what it carries) and its place in the registry of all
  objects stay until the game is left. In the single-player game few things are made and deleted in a session. Online, every player, summon or hireling who comes into view is a new
  body with a pack of its own, and one who leaves and comes back is another.
- **How much:** counted from the sizes of the structures on a 64-bit host, not measured in a game: about 20 kB for a body with 25 items.

  | bodies coming into view | an hour |
  |---|---|
  | 360 an hour (six a minute) | 7 MB |
  | 1,200 an hour (a full town, people coming and going) | 24 MB |

- **Who:** long sessions in crowds; the low tier has a budget of 1,100 MB. The live build has it. **Severity:** low: hours, not minutes.
- **What else stays by design:** a visited place, about 0.1 MB each (some 20 to 40 MB for an hour of touring); the records of what players made
  themselves, 2 to 3 kB each, once one of them has been seen. In the page, the streaming reader and the bridge to WebGPU no list was found that grows without an end.
- **To mend it (not done):** free the body of a removed puppet when its cell is left, or use it again for the next puppet. Both touch the engine's rule that a pointer to an
  object stays good, which scripts, the physics and the Lua side rely on. Not a change for the last days before a release.
- **To measure it:** `node wasm-build/memory-growth.mjs <log>` on an hour's tour (s2069, s2070); "wasm heap in use" and "objects known".
