# 458: a friend's copy under the bridge or ledge the friend is on stayed there

- **Where:** `openmw/files/data/scripts/mp/puppet.lua` (far-gap, stuck and wedged checks).
- **What:** those checks read the *flat* gap for a friend's copy; only an NPC's is judged in 3D (OT3-903). A copy
  that slipped off a bridge, or stood below the ledge its friend had jumped onto, had a flat gap near 0. It walked
  along underneath for good, up to 256 u down.
- **Reproduce:** a friend crosses a bridge and their copy slips off it, or a friend stands on a rock right above
  their copy.
- **Who:** observers of a friend on bridges, decks, ledges and lifts. **Severity:** medium. Reproduced in the
  runner; not identified in the live log (the drift telemetry has no direction).
- **Fix:** `friend.offFloor`: a friend who is on the level (not jumping, falling or climbing) and 48 u or more
  above or below their copy for 1 s is on another floor, and the copy is put there. If that does not hold, for
  example on a lift that never came on this screen, the wait doubles up to 16 s, so the copy does not pop every
  second. Flying and swimming copies are steered in 3D already (380).
- **Proof:** Lua runner, block 458: bridge and ledge stayed 200 and 150 u off before and are closed after; a
  friend jumping on the spot is not chased; a missing floor is tried 6 times or fewer in 40 s. Needs an engine
  rebake (client Lua). OT3-1864.
