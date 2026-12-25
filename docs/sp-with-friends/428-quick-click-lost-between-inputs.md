# 428: a click between two input frames swung on screen and never on the peer

- **Where:** `player.lua` `inputTick`.
- **What:** the owner's input goes out about 30 times a second and the use bit was read only on the frames that
  send. A click that started and ended between two of them swung on the player's own screen, and the avatar,
  whose blow is the real one, never heard of it.
- **Reproduce:** 60 fps or more, weapon drawn, a click shorter than about 35 ms (a trackpad or touch tap).
- **Who:** trackpad and touch players mostly; a normal mouse click (60 to 120 ms) was never lost.
  **Severity:** low.
- **Evidence:** the Lua runner drives the real `inputTick`: 18 of 60 clicks lost at 17 ms (60 fps), 16 of 60 at
  33 ms, 24 of 60 at 21 ms (144 fps), none at 100 ms. Not seen live: the log does not carry the owner's swings.
- **Root cause:** a jump between two input frames is latched until one carries it; the attack was not.
- **Fix (OT3-1838):** the attack press is latched the same way, with a weapon drawn and no menu open.
- **Proof:** Lua runner "finding 428" (three rates failed first; the 100 ms and in-a-menu controls hold).
  Needs an engine rebake. No scenario has run.
