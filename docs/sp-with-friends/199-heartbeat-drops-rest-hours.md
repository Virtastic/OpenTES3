# 199: a WorldTime heartbeat between a rest and its answer slewed the rested hours back

- **Where:** `openmw/files/data/scripts/mp/world.lua` `handlers.MP_WorldTime` (client Lua).
- **What:** a rest adopts its hours into the slew target at once (`pendingJump`) and waits for the
  server's TimeOffset answer. A WorldTime heartbeat landing in between reset the target to the server
  clock + the old offset and cleared `pendingJump`, so until the answer the target sat the rest's
  hours behind the clock and the slew walked the character's clock back (under 24 h; across midnight
  the Day went back and forward again).
- **Repro:** rest 8 h just before a heartbeat; the hour slides back toward the pre-rest hour until
  the answer. Lua runner: 20.0 -> 14.6 after five ticks.
- **Who:** any resting character, when the round trip straddles a heartbeat (pass 155: about 0.2% of rests).
- **Severity:** low.
- **Root cause:** the heartbeat dropped in-flight hours the server had not yet answered for.
- **Fix (OT3-1695):** the heartbeat keeps them held (target = server + offset + held). They are
  dropped only when the server's clock itself took them (advance over 0.5 h past its projection: a
  shared rest, restsPersonal off, where the WorldTime is the echo) or after 30 s with no answer
  (as before). The TimeOffset answer (finding 198's `covered`) and WorldTimeRefused clear them.
- **Proof:** Lua runner "finding 199" (three checks fail before: 14.6, 18.2, a shared echo counted
  twice), 4409 passed, 0 failed. Client Lua: needs an engine rebake. s1606 (finding 198) samples the
  calendar the same way.
