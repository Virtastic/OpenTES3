# 420: the browser's Lua 5.4 lacks functions OpenMW's scripts and Lua mods use (Move 360 threw every frame)

- **Where:** `openmw/components/lua/luastate.cpp` (the Lua setup); first seen in
  `openmw/files/data/scripts/omw/camera/move360.lua:75` (`math.atan2`).
- **What:** the browser runs PUC Lua 5.4.7, built without the 5.1 compat library
  (`wasm-build/build-deps.sh`); the desktop engine and the sim peer run LuaJIT, and OpenMW's own
  scripts, its API docs and Lua mods are written for that. On 5.4 `math.atan2`, `pow`, `log10`,
  `cosh`, `sinh`, `tanh`, `frexp`, `ldexp` and `table.getn`, `maxn`, `foreach`, `foreachi` are nil,
  and `("%d"):format(2.5)`, `math.random(2.5)` and `("|"):rep(2.5)` throw where LuaJIT cuts the
  fraction.
- **Live:** 401 x `[scripts/omw/camera/camera.lua] onFrame failed ... field 'atan2'` in one demo
  session (2026-12-17, engine 541aa95e601e), one per frame for 7.6 s. It was the only Lua error in
  nine days of client logs.
- **What the player sees:** nothing unless they turn on Options > Scripts > OpenMW Camera >
  "Move 360" (off by default). Then, in third person with the weapon sheathed, the body never turns
  to where it walks: it slides sideways and backwards facing one way. The rest of the camera works
  (Move 360 is the last call of the frame handler).
- **Reproduce:** `lua5.4 wasm-build/lua-tests/shipped.lua` without the compat text: "attempt to call a
  nil value (field 'atan2')" for each direction walked.
- **Who:** anyone who turns the mode on; any player with a Lua mod that uses these.
  **Severity:** medium.
- **Fix:** `components/lua/lua51compat.hpp`, a Lua text LuaState runs once on 5.3+ before it makes the
  scripts' read-only libraries: the missing names back, and a fraction where an integer is wanted is
  cut instead of thrown (errors keep the script's line and the function's name; a working
  `string.format` costs one extra pcall, about 0.2 us on the laptop). LuaJIT builds are unchanged.
  `ipairs(ui.layers)` (the API doc's own example) threw "Invalid layer index" at the end on 5.4,
  which has no `__ipairs`: the index now answers nil past the last layer.
- **Audit (every shipped Lua file: 58 omw/builtin, all of scripts/mp):** `atan2` was the only missing
  name. No `goto`, bit operators, `//`, `setfenv`, `loadstring`, `gfind` or `unpack` trouble; every
  engine list answers nil past its end for `ipairs`, except `ui.layers`; no `%d` of a fraction,
  out-of-range `table.insert`/`remove`, fractional `math.random`/`rep`, or bad `%` in a `gsub`
  replacement in shipped code. Left as it is: 5.4 prints a whole float with ".0", so a number
  setting in Options > Scripts can read "5.0" where the desktop shows "5"; `integer % 0` throws.
- **The baked copy:** the browser gets `fsroot/resources/vfs`, a tracked mirror; only `scripts/mp` is
  synced at link. `scripts/omw/ai.lua` had drifted (the avatar target rule of the peer); copied.
- **Proof:** `wasm-build/lua-tests/shipped.lua`, run by `run.sh` under lua5.1 and lua5.4 with the
  answers compared: takes the compat text out of the engine header and executes it, scans every
  shipped script for a name either interpreter lacks, checks the fsroot copy equals its source, and
  runs `move360.lua` in four directions. 6 failures without the fix, 0 with it. A distribution's
  lua5.4 keeps the old math names (LUA_COMPAT_5_3), so the test removes them first. Runner 4576
  passed, RUNNER COMPLETE; syntax gate ok in the web's `-DNO_LUAJIT` mode, g++ and clang. Not yet
  seen in a browser: needs an engine rebake. OT3-1827.
