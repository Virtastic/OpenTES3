# 1128: a respawn with a worn Fortify Health set the bar to the bare maximum over the effect

- **Where:** `openmw/files/data/scripts/mp/avatar.lua` (`mpAvatarDowned`, `revive`).
- **What:** the respawn fills the bars of the simulator's copy (half of them after a repeated death). It wrote the plain
  maximum, also when a worn Fortify was already back on that body: the Fortify's points were gone from the bar, and came off
  all the same with the item. 45 health with a Fortify Health 50 cuirass: 45 after the respawn, not 95, and -5, which is
  dead, when the cuirass comes off.
- **Who:** anybody who dies with a constant Fortify of Health, Magicka or Fatigue on. **Severity:** medium.
- **Cause:** the refill is an event handled a frame after the body stands up; the engine puts constant effects back on a living
  body at its next update. This order is read from the code, not measured in a running game. The fix is right in both orders.
- **Fix (OT3-2313):** the refill goes under whatever runs on the body (`shared.barOnBody`, finding 1126).
- **Proof:** `wasm-build/lua-tests/run.lua`, the block of finding 426: 45/60/160 and 22/30/80 before, 95/60/130 and 72/30/50
  now (Fortify Health 50, Drain Fatigue 30). Peer rebuild. No scenario has run.
