# 2954: a word that came late took the day back

- **Where:** `world.lua` (`tickClock`). Ticket OT3-3838.
- **What the player sees:** nothing at first. "Come back tomorrow" is counted by scripts that look whether `Day` is another than last time. If the calendar goes back a day and
  forward again, they count two days more than there were: a smith is done early, a rented bed is over early.
- **Root cause:** once a minute the server says the hour. Over a line that stood still for some seconds it is an hour that is past, and the page walks its clock back to it.
  A moment after midnight that crosses midnight again.
- **Who:** anybody on a bad line, alone too. **Severity:** low and rare: it takes a word more than about 2.4 s late just after the character's own midnight.
  Live 25 to 27 December: 7 of the 114 minutes measured had an answer that late, the worst 4.8 s. No wrong day was seen: the log does not show the calendar.
- **Fix:** for less than half an hour of the game the clock is not put back over midnight; it is put right once the server's is over midnight too. A larger difference
  (a refused rest) goes back as before.
- **Proof:** Lua runner "finding 2954", red before. Engine image. Live has the fault.
