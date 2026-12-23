# 1519: everybody in a full room was built in one frame

- **Where:** `spawnPuppet` (`openmw/files/data/scripts/mp/global.lua`) and `bodywait.lua` (finding 927).
- **What:** the other players a client shows had no limit per frame. A door into a full place, a way back into one,
  or a login in it brought all of them, 50 at most, in the frame of the first batch of poses. Each body is put together from
  about 15 parts. On a slow line it was worse: finding 927 waits 6 s at most for the files, and when that ended
  everybody came in one frame with the files that were still missing, each read with the game stopped.
- **What the player sees:** the picture stands still a moment after they come in.
- **Who:** anyone in a place with many players. Nobody while a handful are online. **Severity:** medium.
- **How much:** counted, not timed. 50 bodies in one frame before; now 2 a frame (4 in the first), so 50 people are there after
  about 25 frames. What one body costs on a slow computer is not measured.
- **Fix (OT3-2823, client Lua):** `bodywait.lua` hands out 2 bodies a frame, the nearest first; who is left comes
  with the next frames, without another pose. A new look takes one of the two, and until its turn the old one stands.
  One or two friends come at once, as before. The simulator has no limit.
- **Proof:** Lua runner, 50 people behind one door, the same people seen again, the end of the wait on a slow line, a
  new look.
