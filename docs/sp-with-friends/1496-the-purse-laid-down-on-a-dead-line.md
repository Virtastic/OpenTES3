# 1496: money laid on the ground while the line was dead was in the purse again as well

- **Where:** `openmw/files/data/scripts/mp/reconcile.lua` (`withStoredPack`), `objects.lua` (`MP_ObjectSpawnRefused`). Found reading
  [1501](1501-looted-on-a-dead-line-and-out-of-the-door.md) and [1502](1502-put-away-on-a-dead-line-and-back-in-the-pack.md) as merged.
- **What the player notices:** they sell something, the line dies, they lay fifty gold down for a friend. When the line is back the fifty lie on the ground and are
  in the purse too. The same with money taken from a chest and laid down on the same dead line, if both are refused: in the chest and in the purse.
- **Who:** whoever lays down five gold or more in a short loss of the line, after the server had moved their gold. **Severity:** high (money out of nothing), rare.
- **Root cause:** the engine names a pile `gold_005`, `gold_010`, `gold_025` or `gold_100` by its size (`mwclass/misc.cpp` `createGold`, finding
  [1528](1528-a-purse-could-not-be-laid-down.md)). 1501 and 1502 look the drop up by that name, and the pack and the record know only `gold_001`.
- **Fix (OT3-2785):** a pile counts as the `gold_001` it is in both places.
- **Proof:** Lua runner, "finding 1496", two checks, failed before (405 gold where 255 are left). Not played.
- **Needs:** an engine rebake (client Lua only).
