# 1529: a thing dropped from a height was told to nobody and lost

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`onItemActive`).
- **What:** you levitate, or stand on a tower or a bridge, and drop something, to be lighter or for the friend below. It falls
  to the ground as in the original, but only you see it: the friend finds nothing, and once you leave the place it is gone
  for you too. Your pack is short of it.
- **Why:** the page takes a new thing for the player's own drop when it lies within 600 units (about 8.5 m). The engine's drop
  falls straight down, however far (`worldimp.cpp` `dropObjectOnGround`).
- **Reproduce:** `wasm-build/lua-tests/run.lua` "finding 1529". In the game: levitate to twice a house's height, drop a sword.
- **Who:** everybody, seldom. **Severity:** medium (the thing is lost for good).
- **Fix (OT3-2748):** what appears straight below the player (within 100 units sideways) is their drop at any depth.
- **On the live server (8093645c):** yes, by its source.
- **Proof:** the runner's check failed before; what lies far off sideways or above is still not taken for a drop. Engine
  rebake (client Lua). No game has run.
