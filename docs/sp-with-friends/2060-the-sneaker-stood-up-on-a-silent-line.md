# 2060: A line or a page that stood still for a second stood a sneaking player's body up in front of the guard

- **Where:** `openmw/files/data/scripts/mp/avatar.lua` (`stop`, the branch for more than 1.0 s without input), on the simulator.
- **What:** your body on the simulator is the one the guards look at. When nothing comes from your page for more than a second, the body stops walking, and it also stood up. A body that does not sneak has no Sneak in the sum, so
  everybody in reach notices it. Your own screen went on showing you crouched, with the eye.
- **Who:** whoever sneaks on a line with gaps, or on a page that stands still for a second (a cell loading, a tab in the background). Alone too. **Severity:** high for a thief: an enemy attacks, or the blow from behind is an ordinary one.
- **Live:** the same code is in the live build (8093645c), by reading.
- **Cause:** all modifiers were dropped together, so that nobody stays hidden by falling silent. But who falls silent stands still, crouched, as they last said; the original has nobody stand up by themselves.
- **Fix:** who crouched stays crouched while the line is silent. The body still stops walking and running. A downed body still drops everything.
- **What stays:** a player who cuts their own line stays crouched for as long as the body is kept. They cannot move or strike in that time.
- **Proof:** Lua runner, the checks "finding 2060" (with the old `avatar.lua` "two seconds without a word leave a sneaking body crouched" fails). Not seen in a running game.
- **Needs:** peer image (its Lua). **Ticket:** OT3-3150.
