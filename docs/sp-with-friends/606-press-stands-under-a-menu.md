# 606: an attack or spell press stays pressed while a menu is open

- **Where:** `openmw/files/data/scripts/omw/input/playercontrols.lua` (`onFrame`), baked into the engine data.
- **What, online:** open the inventory with the attack button down and the weapon stays drawn back for as
  long as the menu is up, the button long released, and "cannot change weapon" answers every try to take
  it off. It swings when the menu closes, at whoever stands there by then, to no effect: the sim peer
  struck when the menu opened. A spell whose press fell on the very frame before a menu came up (a guard,
  a friend's trade) is cast again and again until the menu closes or the magicka is gone.
- **Severity:** low.
- **Root cause:** the script writes `controls.use` only while no menu is open. In the original, and in single
  player here, the world stops with the menu, so the value left standing did nothing.
- **Fix (OT3-1975, client Lua):** with a menu open over a world that goes on, the press is let go, as the
  touch controls (`touch.lua`) and the input sent to the peer already did. A paused world is as before.
- **Proof:** the Lua runner loads the real script: two checks fail without the fix. That the engine casts on
  every frame the control stands is read in `character.cpp` and `actors.cpp`, not run.
