# 435: a note a frame held the story notes back for minutes

- **Where:** every client and the sim peer, `openmw/files/data/scripts/mp/avatars.lua` (the script
  note meter: `queueNote`, `scriptNotesTick`).
- **What:** what a script does that only this engine saw (an Enable, a PlaceAtPC actor, an item a
  dialogue result took) is queued and sent first in, first out, at 20 a second. Some notes say what
  something *is* (an AI package is done, an actor is being moved, this weather, this script runs),
  and a script or an AI can say that every frame. At 30 fps that is 30 in and 20 out: the queue
  grew by ten a second for as long as it lasted, and a story note behind it left minutes later.
- **Seen live (2026-12-21, one player's session, nine days of logs searched):** three script-made
  events reached the server 5:29, 6:23 and 8:34 after the player had left the cell they happened in.
  The first (a container) and the last were refused as out of reach. The last was the Dark
  Brotherhood assassin (`dbattackScript`, PlaceAtPC after a rest): **the attack never came**.
  Journal entries of the same minutes were on time, so the connection and the outbox were not late.
- **Reproduce:** in the Lua runner, one note a frame of any of these kinds at 30 fps for 80 s, then a
  `spawn` note: it had not left 10 s later, with 881 notes still in front.
- **Who:** anyone, alone or with friends. **Severity:** high when it happens (a quest event is lost),
  rare in the logs.
- **Root cause:** only script effects (OT3-286) were merged while they waited; every other kind took
  a slot per frame. Two of them took slots for nothing: `aidone` on a client, whose handler drops it
  unless that client holds the cell, and a move still under way, which is only remembered until the
  actor comes to rest.
- **Fix:** one waiting note per fact (kind, ref or region or script, causer), with the latest value.
  Enable notes also keep scripts apart, and the newest toggle of a ref always goes last. Merged
  disposition notes keep the value the first one started from. A client's useless `aidone` and an
  unfinished move take no slot. Events (spawn, say, confiscate, activations) are never merged.
- **Proof:** Lua runner, the `finding 435` checks (12 of them failed first). Needs an engine rebake,
  and a peer rebuild for the peer's own queue. Plane OT3-1826.
- **Not known:** which note filled the queue in that live session. The delay fits one note a frame,
  but the log does not name the kind, so the live case is explained by inference, not shown.
