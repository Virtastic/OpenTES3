# 516: the sim peer re-read every NPC's equipment and mood on every frame

- **Where:** `openmw/files/data/scripts/mp/actors.lua` `broadcastCell` (sim peer).
- **What:** equipment and mood (disposition, Fight/Flee/Alarm, combat memory, AI package) are meant to be read
  every half second. The next read was only put off when something had changed, so an NPC nobody touched was
  read in full on every peer frame, 20 times a second, in every cell the peer holds.
- **Reproduce:** Lua runner "finding 516": before the fix 30 reads of each kind per untouched NPC in two
  seconds, and all 20 NPCs of the cell in the same frame.
- **Who:** everyone once the peer is short of time: it runs one world on one thread, and past its budget all
  NPCs move in slow motion. **Severity:** high for large numbers of players, nil in a small group.
- **Fix:** the next read is set after every read (as `variants.lua` already did), and each NPC has its own
  place in the half second, so a cell's NPCs do not all fall on one frame. Poses, health bars and deaths still go out
  every frame. A player entering a cell still gets every NPC on the next frame.
- **What changes for a player:** an NPC that puts on or takes off something, or changes its mood, can show it
  up to half a second later. Before, that only happened when it had changed something in the last half second.
- **Proof:** the runner test failed first and passes (at most 5 reads in two seconds, at most 4 of 20 NPCs per
  frame). How much peer time it saves is **not measured**: run the soak with `OSG_STATS=1` on both images and
  compare the Lua time per frame. Needs an engine rebake and a peer rebuild. OT3-1949.
