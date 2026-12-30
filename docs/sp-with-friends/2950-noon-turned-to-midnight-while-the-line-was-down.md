# 2950: noon turned to midnight while the line was down

- **Where:** `openmw/files/data/scripts/mp/world.lua` (`reset`), `DateTimeManager::getSkyTimeStamp`. Ticket OT3-3838.
- **What the player sees:** somebody who has waited or rested plays on under the shared sun. The line drops for some seconds: the sky jumps to the hour of their
  own clock (after a rest of twelve hours, noon to midnight) and back again when the join is answered.
- **Root cause:** a rest moves the character's own clock, and the engine draws the sky so many hours behind it (OT3-1096). Leaving the world took that lag away,
  and a lost line runs through the same place, with the engine still drawing.
- **Who:** whoever has rested by anything but whole days, at each reconnect in the same page. **Severity:** low (looks), but it is a sudden change of day and night.
  Live 25 to 27 December: three reconnects in the same page, one of them (2 s) by a character 17 hours ahead of the sky.
- **Fix:** the lag stays. The clock runs on, and the sky behind it. Every join says it anew, for a character who never rested too.
- **Proof:** Lua runner "finding 2950", red before. Not to be seen by s2520 (the mirror stops with the line). Engine image. Live has the fault.
