# 1304: a fight that ended while you were out went on, for you alone

- **Where:** `scripts/mp/actors.lua` `MP_ActorDisposition` (new: `actors.apIsCalm`), `scripts/mp/companion.lua`
  `fightover`. Read by `mwclass/npc.cpp` `Npc::activate` and `mwmechanics/actors.cpp` `getEnemiesNearby`.
- **What the player sees:** a thief is caught in a shop, runs out of the door, pays the fine and comes back. The
  shopkeeper stands there calm, but answers "in combat" and will not talk or trade, and the player cannot rest
  near them, until the page is reloaded. The same with anybody who was fighting you when you left.
- **Who:** the player who left. Others who stood there all the time saw the fight end. **Severity:** medium.
- **Root cause:** a client's copy of an NPC runs no AI. The sim peer says when a fight starts and when it ends, and
  each is said once, to those who see the cell. Whoever had left missed the end and kept a Combat package that
  nothing runs and so nothing ends. Finding 536 says a running fight again to a newcomer; nothing said that one was
  over (OT3-679 does, for the private copies of a story fight only).
- **Fix:** the peer already tells everybody who comes in what each actor is doing (`ap` in `ActorDisposition`, finding
  516). When that is an ordinary package or none, and there is no foe, an old fight comes off the copy. A spell or a
  sidestep in the middle of a fight, and a foe that is named, leave it alone.
- **Limit:** the fight has to be over on the sim peer. If it is not (the fine is unpaid), it goes on, as it should.
- **Proof:** Lua runner, the `finding 1304` checks (4 failed first). Not played yet: `s2133` leaves in the middle
  of a fight and comes back (unrun). Needs an engine rebake. Plane OT3-2464.
  Played on 60271e3a (12-23): nothing said about this finding. `s2133` looked for the guard under a key the page does not
  use, and took another guard's arrest window for an answer in the fight. It reads the fight from A's own copy now.
