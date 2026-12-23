# 1527: arrows, bolts and throwing weapons laid on the ground were deleted

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`onItemActive`).
- **What:** you drop twenty arrows for a friend, or to get under your weight limit. They are gone the moment they touch the ground:
  the friend sees nothing, you see nothing, and the pack is short of them. The same with bolts, throwing knives, stars and
  darts, one or a whole stack. A trade or a chest was not affected.
- **Why:** backlog 109 (2026-09-15) took ammunition that appears near the player for the page's own copy of a missed shot,
  beside the simulator's real one, and removed it. No engine leaves a shot lying: each one ends in the air, in a body or in a
  wall. So the only ammunition that ever appeared there was what the player had laid down.
- **Reproduce:** `wasm-build/lua-tests/run.lua` "finding 1527". In the game: drag arrows out of the inventory onto the ground.
- **Who:** everybody, alone too. **Severity:** high (things lost for good; enchanted arrows and quest darts as well).
- **Fix (OT3-2744):** the rule is gone. Ammunition laid down is told to the server like any other thing.
- **On the live server (8093645c):** yes, by its source.
- **Proof:** the runner's checks failed before (3 of 3 deleted) and pass now. Engine rebake (client Lua). No game has run.
