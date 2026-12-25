# 432: a quick attack made on the move was not shown on friends' screens

- **Where:** `player.lua` `movementTick` (the pose sender).
- **What:** friends see your swing from the attack bit of your pose, and poses go out 15 times a second. A
  click that started and ended between two of them was never sent: the enemy lost health and nobody was seen
  swinging. Standing still it worked, because nothing had been sent for a while.
- **Who:** whoever fights beside a friend who clicks quickly. **Severity:** low (looks only; the blow itself
  goes by the input stream, finding 428).
- **Evidence:** the Lua runner drives the real pose sender: on the move 20 of 60 clicks of 33 ms were shown,
  40 of 60 of 50 ms (60 fps) and 31 of 60 of 35 ms (144 fps). Live, 63% of 615 blows were quick clicks
  (strength under 0.15); the log does not say how long each click was.
- **Root cause:** a jump sends its pose on the frame it starts. An attack waited for the next interval.
- **Fix (OT3-1854):** the frame an attack starts sends a pose too, one per press and none from a menu.
- **Proof:** Lua runner "finding 432" (three rates failed first; controls: standing still, a held attack adds
  one pose, a menu sends none). Needs an engine rebake. No scenario has run.
