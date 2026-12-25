# 2109: the game's clock ran on while a movie played

- **Where:** `openmw/apps/openmw/engine.cpp` (the browser's main loop, `EmscriptenLoop::tick`).
- **What the player gets,** in the first frame after a movie, with a minute of game time in one step:
  - Online, with something worn that restores magicka all the time (a constant enchantment): magicka is gone. The page takes what the item should have given
    in that minute off what it finds, and tells the server the rest as spent (`identity.lua`, `trackLocalChange`). Health cannot be lost this way.
  - Flames, smoke and spell effects near them die and start again all at once. A spell's glow that had just begun is over.
- **How to reproduce:** s2134, VERDICT 2109: the clock before and after a movie. Magicka and flames: only read.
- **Who:** everybody at a movie; the magicka only with such an item. **Severity:** low. The line is in the live version too.
- **Root cause:** the desktop stops inside `playVideo`, and its clock with it. The browser plays a movie in frames of its own, and the loop
  counted each as time of the game (the simulation clock: Lua's timers, particles, effects). The hour of the day was never touched.
- **Fix (OT3-3210):** a tick that began with a movie up is not counted.
- **Proof:** `movieheld734.test.ts`, 2109 (the wiring; fails on the old source); C++ syntax gate. s2134 VERDICT 2109: PASS on 65b8c54f (12-23, `n0movie-on.out`), the release head still to come.
- **Needs:** an engine rebake.
