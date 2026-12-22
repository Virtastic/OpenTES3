# 677: an NPC that had just come through a door was saved in the new cell at the spot it had in the old one

- **Where:** sim peer: `openmw/files/data/scripts/mp/voidheal.lua` (`saved`), `actors.lua` (`snapshotCell`).
- **What:** since finding 519, while a body has nothing below it the cell's record says the last spot where it stood over a
  floor, never a place under the world. The function that gives that spot did not ask which cell it was in. A companion,
  follower or escort that came through a door and was not over a floor at the first check in the new cell (over the seam
  between two floor pieces, or its floor not loaded yet) was written into the new cell with the coordinates it had in the
  old one.
- **What the player notices:** only when that record is used, at the next start of the simulator or the next time the cell
  is handed out: the companion is outside the walls of the room, or far from the door in the open land. Finding 519's own
  check then brings most of them back within seconds, so it is short, not lost.
- **Severity:** medium. New since the live release: 519 is not live.
- **Fix:** the holder says which cell it writes, and a spot from another room is not used. Outdoors every square is the
  same ground with the same coordinates, so a spot in the next square still serves.
- **Proof:** Lua runner, "finding 677" (in the block of finding 519): 3 checks failed before, pass after. Not run in an
  engine. Peer rebuild. OT3-2242.
