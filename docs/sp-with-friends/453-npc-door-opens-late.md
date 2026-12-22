# 453: a companion or escort walks through a door that is still shut on screen

**Where:** `openmw/files/data/scripts/mp/objects.lua`, the sim peer's door poll in `objects.tick`.

**What:** an NPC that opens a door on its way (a follower, an escort, a traveller, somebody chasing the player) walks through
it while it is still shut on the player's screen. The door swings open up to two seconds later, behind them. Wandering NPCs
never open doors (`AiPackage::openDoors`).

**Root cause:** NPCs live on the sim peer. It looked at its doors once a second and reported one only when its one-second
swing was over.

**Fix (OT3-1903):** the peer reports a door as soon as the poll sees it turning, by where it is going (`objects.doorOpens`,
finding 452). The poll itself stays at once a second, so the door can still be up to about a second late.

**Proof:** Lua runner, "finding 453", ten offsets against the poll with 0.1 s of network each way: at worst 2.15 s before the
door starts to move, 1.20 s after. Not seen in a running game.

**Severity:** low. **Who:** everyone with a follower or an escort. **Ships with:** peer rebuild.
