# 1062: a companion led through an ordinary door stood still at the entrance for its own player

- **Where:** the simulator's `variants.lua`, `variants.rehome` (since OT3-271, 2026-11-12).
- **What the player sees:** you lead somebody through a door. They stand at the entrance and do not move again, while on the simulator they walk
  beside you and fight. A script on the page that asks how near they are gets the wrong answer: with Saenus Lusius left at the entrance of the
  Gandrung Caverns, Gualtierus Spurius (`bm_smugglers` 90) was not calmed.
- **Who:** the private copy of any companion or escort, alone or in a party, at any door or cell border. By chance: about 66 of 210 crossings in
  the logs of 65b8c54f have both lines below in one frame (time stamps 4 ms apart or less, so an estimate). **Severity:** high.
- **Root cause:** whoever comes through a door with you steps off the landing point (`carrySpots`), a teleport by script: until the frame ends the
  body's count is 0. The server's word that files the copy in the new room (`VariantRehome`) may be handled in that same frame. `rehome` gave
  the body the new room's phase only with a count above 0, so it kept the phase of the room it had left. Positions go out by phase, nobody in
  the new room has the old one, and every position was held back (`actorTagId`).
- **The log** (65b8c54f, Saenus into the caverns, "step aside" / "re-homed"):

  | Run | Times | Result |
  |---|---|---|
  | 24 Dec, try 1 | 02:44:35.732 / .733 | stopped at 90 |
  | 24 Dec, try 2 | 02:46:33.916 / .916 | stopped at 90 |
  | 24 Dec, try 3 | 02:48:41.206 / .242 | through to 100 |
  | 23 Dec | 22:43:43.927 / .972 | through |
  | 23 Dec; 24 Dec, two runs | 22:42:42.969 / .969; 01:36:04.323 / .323; 01:37:07.172 / .172 | stopped; the character died within three seconds, so these prove little |
- **Fix:** the body is tagged while a teleport is under way too. One that is gone gets no tag. The tag it had before stays in the table until the
  simulator's process ends or its number is tagged anew; numbers start again only when a world is loaded anew in the same process. That was so
  before this fix, and it corrects the message of 024ea69c3, which says the old tag goes with the session.
- **Proof:** the Lua runner (`wasm-build/lua-tests/run.lua`, "finding 1062"): re-homed at count 0 the body carries the new phase and its position
  goes out under it; both fail without the fix. A second reader ran the same and agreed. Not played yet: s2232 (doors until both lines fall into one frame) is planned.
- **What heals it without the fix** (by reading, not tested): the next door, unless the same chance strikes again; leaving the room without the
  companion, or logging out while nobody else is in or beside the room, once the simulator has let the room go. With another player still
  there a relog does not.
- **Live:** 8093645c has the same line. **Needs:** the peer image. **Ticket:** OT3-3441.
- **Left for January:** `removeBody` in the same file skips a body in the middle of a teleport as well (OT3-3442).
