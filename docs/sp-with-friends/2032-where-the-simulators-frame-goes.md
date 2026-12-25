# 2032: nothing said what the simulator's frame is spent on

- **Where:** `openmw/apps/openmw/phasesplit.hpp`, `engine.cpp`, `mwlua/luamanagerimp.cpp`; `scripts/mp/guard.lua`, `global.lua`.
- **What:** how many cells and players one simulator carries decides how many spread-out players fit (72 cells, about 45 to 60 players), and its log told
  the number of actors and objects but not what a frame costs. The engine statistics can be switched on for a soak; no soak with them was found.
- **Seen from outside** (thread times of harness simulators, read from /proc on a busy machine, 47 readings): the main thread and the Lua thread run one after
  the other, and **Lua is 40 to 55 % of the frame**. About 50 actors, 2 cells, 2 or 3 players: main 5.4 to 6.6 ms, Lua 3.7 to 5.4. 52 actors, 12 cells, one or two players: 6.8 to
  7.3 and 5.4 to 5.6. 59 or 60 actors, 12 cells, 10 or 11 players: 7.3 to 8.5 and 7.9 to 9.7. So a player costs roughly 0.3 ms of Lua a frame and less than
  0.15 ms of the main thread, with some 3 ms of Lua there from the start.
- **Fix (OT3-3223):** once in about 600 frames (30 s) the simulator writes two lines, in ms per frame:
  `[mp] sim frame: all= worst= lua= script= mech= phys= world= update= | lua: gc= lists= inbound= timers= events= engine= local= global= send=` and
  `[mp] sim lua: actors.tick= objects.tick= MP_...=`, the sixteen dearest steps and event handlers of the global script. A handler that calls a step counts in both.
- **Cost of the measuring:** in the engine at most about 35 clock readings a frame, the same number however many actors or players there are: about a thousandth of
  a millisecond (31 ns a reading, measured here). In Lua the clock runs in one frame of 13 only, two readings for each step and event, 0.23 microseconds
  together (measured under LuaJIT): with 100 players, by estimate, 0.1 ms in such a frame and under 0.01 ms a frame on average. So the second line is of 46
  frames out of 598: good for what happens in every frame, rough for what happens once in a few seconds. In the browser the engine reads no more clocks than before.
- **Proof:** `server/test/phasesplit.test.ts` (the real header, compiled), the Lua runner; syntax checked with g++ and clang. Peer image rebuild (C++ and its Lua).
  Run in a simulator on 23 December (build 65b8c54f, s1011): both lines every 30 s; the numbers are in `docs/CAPACITY-2026-11-16.md` section 10.
