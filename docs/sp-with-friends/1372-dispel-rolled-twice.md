# 1372: a Dispel was rolled twice and took more than it should

- **Where:** `openmw/files/data/scripts/mp/avatars.lua` (`BAR_CARRIED_EFFECT`).
- **What:** Dispel gives each running spell its own chance to end. What it took off travels to the other body as removals. The Dispel
  itself went over too (it stays on the body for a second) and was rolled again there, and what the second roll took
  was reported back. A Dispel of 50 ended about three spells in four instead of one in two. The same for an enemy's Dispel
  on the player.
- **Reproduce:** Lua runner, "finding 1372".
- **Who:** anyone who casts Dispel, or meets it, with spells of their own running. **Severity:** low.
- **Fix:** a Dispel is not repeated on the other body; its results are, as before.
- **Proof:** Lua runner "finding 1372", failed before, passes now. Not played. Engine rebake and peer rebuild. OT3-2479.
