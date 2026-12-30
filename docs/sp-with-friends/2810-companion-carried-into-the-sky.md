# 2810: a leap with a Scroll of Icarian Flight carried the companion beside the player up into the sky

- **Where:** `openmw/files/data/scripts/mp/player.lua` (the declared jump), `shared.lua` (`flungUp`); the carrying itself is `global.lua` `MP_PlayerCellChange` on the simulator.
- **Who:** a player with a companion, an escort or a summoned creature beside them who uses a Scroll of Icarian Flight, on a slow page or an uneven line. **Severity:** low, rare. Ticket OT3-3815. Live has it, by reading.

## What the player notices

They leap. Some way up their companion hangs in the air beside them, falls, and is hurt or dead. In the original a companion stays on the ground and walks after them.

## Cause

A move of more than 256 units in one frame is announced like a teleport, and the scroll throws the body at more than 8,000 units a second: at 30 frames a second every frame of the leap is one. The simulator leaves the followers to walk when such a move ends
within 800 units of where it began (OT3-1002). A page at ten frames a second goes further than that in the first frame, and a line that gives three or four announcements at once makes one long move out of them. The followers were then carried as on a journey.

## Fix

The page says of such a leap what it says of a Recall: nobody comes along (finding 025). It is known by two things together: the body is in the air, and it leaps with a speed that no ordinary body has. Doors and journeys carry the followers as before.

## Proof

Lua runner, "finding 2810": the leap, an ordinary jump, an overloaded body, and a door taken with the scroll still working. Not run, not played.

- **Needs:** an engine image (client Lua).
