# 1062: a companion led through an ordinary door stood still at the entrance for its own player

- **Where:** the simulator's `variants.lua`, `variants.rehome` (since OT3-271, 2026-11-12).
- **What the player sees:** you lead somebody through a door. They stand at the entrance and do not move again, while on the simulator they walk
  beside you and fight. A script on the page that asks how near they are gets the wrong answer: with Saenus Lusius left at the entrance of the
  Gandrung Caverns, Gualtierus Spurius (`bm_smugglers` 90) was not calmed.
- **Who:** the private copy of a companion or escort, alone or in a party, at doors and cell borders. Not rare: whenever both lines below fall into one
  frame. In s2232 that was so for most first visits to a room (among them all 8 in one run), and now and then between rooms already loaded.
  In the older logs of 65b8c54f it was about 66 of 210 crossings (estimated from the time stamps). **Severity:** high.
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
- **Proof, played** (s2232 on 65b8c54f, 24 December, one player with Saenus Lusius, script classes on; every door judged by where the page draws
  him and where the simulator has him):

  | | One frame (0 or 1 ms) | Different frames (26 to 52 ms) |
  |---|---|---|
  | without the fix, three runs | 10 doors, 10 frozen | 22 doors, 0 frozen |
  | with the fix, one run | 6 doors, 0 frozen | 2 doors, 0 frozen |

  Two more doors without the fix fell into one frame and were not judged. When he was frozen the page got none of his places. The player was
  moved between the rooms by a script line, not by a hand on a door.
- **`bm_smugglers` with the fix** (alone, the same build): through to 100 three times of three, Spurius calmed each time. In the first run both lines
  fell into one frame at the cave door (04:40:41.934 / .934), the case that had stopped the quest every time before; in the others 38 and 22 ms.
- **Proof, Lua runner** (`wasm-build/lua-tests/run.lua`, "finding 1062"): re-homed at count 0 the body carries the new phase and its position goes out
  under it; both fail without the fix. A second reader ran the same and agreed.
- **Not played:** a party, and a companion led over an outdoor cell border.
- **What heals it without the fix:** a door at which the two lines fall into different frames (played). By reading only: leaving the room without the
  companion, or logging out while nobody else is in or beside the room, once the simulator has let the room go. With another player still
  there a relog does not. s2232's looks after going back and after a relog show nothing: he was not moved in between.
- **Live:** 8093645c has the same line. **Needs:** the peer image. **Ticket:** OT3-3441.
- **The same in `removeBody` (January, OT3-3442, by reading only, never seen):** a copy the server took back in the frame of a teleport lost its row and stayed as a body, a second one whom nobody
  moves. Only "the place is not held any more" had thought of that (finding 2104). Now every reason does: he is out of sight at once and removed when he has landed. Lua runner, "3442"; result on
  the ticket. **Not played.** Peer image.
