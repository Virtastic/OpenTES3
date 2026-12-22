# 141: a remove of an object already gone retried once a second until its cell unloaded

- **Where:** `openmw/files/data/scripts/mp/retry.lua`, `retry.tick` (removes queue; OT3-1612).
- **What:** `retry.remove` on an object something else had already removed (another remove, a
  pickup, a script's Disable+delete) was refused ("Can't remove 0 of 0") and queued, and the tick
  called `remove()` again once a second for as long as the cell stayed loaded.
- **How to reproduce:** remove a world object, then call `retry.remove` on it in a later frame;
  `retry.pendingRemove(obj)` stays true.
- **Who:** nobody sees it; the peer and clients carry a bounded queue row and a throw per second.
- **Severity:** low (no gameplay effect).
- **Root cause:** a removed object stays `isValid()` at count 0 (`World::deleteObject` keeps the
  ref registered until its cell unloads); the tick dropped a row only on `not isValid()`. The
  runner's mock made a removed body invalid, which the engine never does. Count 0 alone is not
  proof: a teleport in flight also reads 0, but only until the end of its frame.
- **Fix:** two refusals at count 0 a second apart end the row. Also corrected the runner mocks to
  model the engine (retry body: a removed object stays valid at count 0; `frameworld.lua`'s
  `moveInto`: a non-stacking move lands as the SAME object with its count back and a
  `parentContainer`, per `ContainerStore::addNewStack` + `registerPtr`; a stacking move grows the
  held stack and leaves the mover at 0) and `reconcile.lua`'s header, which stated the old rule.
  No test relied on the wrong `moveInto` behaviour (4282/0 with the mock changed alone).
- **Proof:** Lua runner "OT3-1612: a remove of an object already gone ... stops retrying" fails on
  the old code (61 tries), passes now; the mid-teleport cases still remove. Runner 4287/0.
