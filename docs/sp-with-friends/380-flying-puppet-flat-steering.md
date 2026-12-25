# 380: a levitating or swimming friend's copy could not rise or sink

- **Where:** `openmw/files/data/scripts/mp/puppet.lua` (steering), `interp.lua` (`bodyControls`, `velocity`).
- **What:** the engine moves a flying or swimming actor along its *pitched* heading
  (`mwphysics/movementsolver.cpp`: forward = (sin y cos p, cos y cos p, -sin p)). The puppet steered
  with flat controls only and copied the friend's look pitch. A friend levitating straight up (or
  hovering after a climb) left their copy on the floor; a friend climbing steeply had a copy that
  covered cos^2 of the horizontal and lagged vertically. The gap only closed by the 256 u distance
  snap, which then fired every second (snap cooldown) while the friend kept climbing. Same for a
  friend diving or surfacing in water.
- **Reproduce:** two players; A casts Levitate and rises vertically by looking up and pressing
  forward with little horizontal travel, or hovers 200 u up. B sees A's body on the ground, then
  popping up in steps.
- **Who:** every observer of a levitating or swimming friend. **Severity:** medium (visual, constant
  teleport pops; the authoritative pose was right).
- **Root cause:** flat steering (`Interp.bodyControls`) for a body the engine moves in 3D.
- **Fix:** `Interp.flyControls(cx, cy, cz, yaw, top, cap)` returns forward and side controls plus the
  pitch that makes the forward axis carry the vertical rate; `Interp:velocity` also returns the
  vertical rate. `puppet.lua` uses it when the copy is swimming or has Levitate (relayed by
  `avatars.lua` VISIBLE_EFFECT), and steers a vertical gap of STEER_START or more even when the
  flat gap is small. Ground copies are unchanged.
- **Proof:** Lua runner, finding 380 block (fails before: no flyControls; passes after). Needs an
  engine rebake (client Lua). Scenario s1790 (rise, hover, dive, surface; no snap, within 64 u) written, not run. OT3-1752.
