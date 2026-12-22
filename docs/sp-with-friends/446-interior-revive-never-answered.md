# 446: a respawn applied as an interior is granted is never answered

- **Where:** `openmw/files/data/scripts/mp/actors.lua` `trackReviveEdge`, `MP_ActorRevive`,
  `reviveRetryTick`, and `broadcastCell`'s left-cell loop.
- **What:** when an NPC's death is forgotten (its respawn is due) the server asks the sim peer to stand the
  body up and waits for the peer's revive edge; until then it asks again at every cell entry for ten
  minutes. For an interior the ask arrives with the grant, before the room is live on the peer. The row
  that was to send the edge (OT3-839) named no body, so the next frame took it for an actor that is gone
  and dropped it. No edge was ever sent for an interior.
- **Player-visible:** each further ask was applied to an NPC already standing, and it removes the
  Combat package: **a cave bandit fighting one friend lost its fight when the next friend walked in**
  (it has to pick the fight up again). Clients in the room were not sent the revive either, and a death
  reported without a hitter was dropped as `stale_corpse_death` while the ask was open.
- **Live evidence:** `world.revive_forgotten` 40 times. Addamasartus: three bandits stood up at the first
  entry, asked for again 5 s and 12 s later as the party followed; every one of the ten revive edges in
  nine days was from an exterior cell.
- **Who:** anyone who returns to a cleared interior after its respawn, mostly parties. **Severity:** medium.
- **Fix:** the row carries its body, so it survives until the room is live and the edge goes out. An ask for
  a living actor is answered the same way and changes nothing on it.
- **Proof:** Lua runner, 2 checks "446", both failed first (0 edges sent; the living NPC stood up again and
  its Combat package removed). Read in the code and log, not seen in a running game: how long the calmed
  bandit takes to attack again. Needs a **peer rebuild**. OT3-1840.
