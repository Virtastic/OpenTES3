# 448: a corpse did not lie where it fell

- **Where:** `openmw/files/data/scripts/mp/puppet.lua` `onUpdate` (the dead branch);
  `actors.lua` `MP_ActorAuthorityGrant`, `killRecorded`, `noteCellDeaths`.
- **What, for a player who comes after the fight** (a friend arriving later, a relog, a second visit): their
  engine loads the NPC alive at its content spot (a levelled creature: at its spawn spot) and the cell's
  record kills it there. A dead puppet ignored every pose, although the sim peer goes on streaming its
  corpse. So the body lay at the spot the NPC began from: a bandit chased out of a camp lay at the fire for
  one friend and down the road for the other. **"It is over here" pointed at bare ground, and the loot was
  somewhere else for each of them.**
- **What, for everyone after a restart of the sim peer** (every deploy): the peer's own copy loads alive at
  its content spot and is killed there too. The grant's snapshot has the corpse's place, but its dead
  entries were skipped (they once killed respawned guards again, #287).
- **Reproduce:** draw a cave NPC to the entrance, kill it, let a friend walk in.
- **Who:** friends who are not in the fight together; everyone after a deploy. **Severity:** medium.
- **Fix:** a dead puppet more than 128 units from its holder's corpse is laid beside it once that corpse lies
  still; one seen to fall, a step off, is left alone. On the peer a recorded death is applied where the
  snapshot had the corpse; a dead entry whose death the record forgot moves nobody.
- **Proof:** Lua runner, 6 checks "448"; the late friend's body, the falling body and the restarted peer's
  failed first. Read in the code, not yet seen in a running game (a sweep scenario with a late friend at a
  dragged corpse would show it). Needs an **engine rebake and a peer rebuild**. OT3-1848.
