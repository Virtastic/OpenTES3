# 2953: the neighbour region's weather was told for this one

- **Where:** `world.lua` (`tickWeather`, `MP_WorldWeather`). Ticket OT3-3838. The engine's half (the change that ended under the neighbour's sky for good) is OT3-3780.
- **What the player sees:** everybody in a region turns to the weather of the region next to it, and back again, when the one who holds its weather crosses the border.
- **Root cause:** the holder says what their own sky turns to. (a) Over the border and back within one change of weather (about 66 s), the engine first ends the change to the
  neighbour's weather and has this region's queued behind it. (b) For up to a quarter of a second after a border the page still takes itself to be in the old region,
  while the sky already turns; if the look at the weather (every 2 s) falls in there, the region left behind keeps the neighbour's weather until it rolls again.
- **Who:** friends in one region, one of them on a border. **Severity:** low. Live 25 December: the Ascadian Isles were told the Bitter Coast's weather for 8 s (a), once in three days.
- **Fix:** (a) a region just handed over is not spoken for until the sky turns to the weather it was handed over with, two minutes at most; (b) nothing is said while the
  cell's region is another than the one we hold.
- **Proof:** Lua runner "finding 2953", red before. Engine image and simulator image (its Lua is the same file). Live has the fault.
