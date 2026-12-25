# 903: every simulator restart, and so every deploy, deleted a bought pack animal and all it carried

- **Where:** `server/src/core/worldstate.ts` (`purgeNamedActors`, `withPeerView`),
  `openmw/files/data/scripts/mp/objects.lua` (`MP_ObjectPlace`, on the sim peer).
- **What:** Rerlas Mon's pack rat (Mournhold) is an actor her dialogue places. Its row in the cell document
  is private to its buyer, and what is stored on the animal is the container row under the same key.
- **Result:** when the sim peer's session ended, every runtime actor it had named was deleted from the
  document, the pet and its container row included. A normal server stop ends that session before the stores
  close, so a deploy did the same as a crash. The rat was gone, and so was everything the player had put on
  it. In the single-player game both are in the save. Findings 270 and 271 kept the pet through a logout
  and past 15 minutes; 900 kept its goods from the shop rules.
- **The same row, other victims:** the living hunters of the Bloodmoon werewolf hunts (finding 636). They
  wait for their owner because the character's own count of them does; after a deploy they were gone and the
  count never reached zero, so the hunt could not be finished.
- **How to reproduce:** buy the pack rat, put something on it, restart the peer (or the server), look for it.
- **Who:** anybody who bought a pet, or stands in one of those hunts, alone or with friends. **Severity:**
  high (stored goods lost; a main quest stage out of reach).
- **Root cause:** the purge is right for creatures a new engine rolls itself (levelled lists). A private
  spawn is not rolled again: the new engine builds it from its row. That was already the rule for a row found
  when a peer takes a cell, but the row had been deleted when the old peer left.
- **Fix (OT3-2165):** the purge leaves private spawns alone. They go by their own rule only (the owner has
  left, 15 minutes, 60 days for a counted hunter, never for a pet that follows its buyer). What a private
  spawn conjured is marked and still ends with the engine that ran the spell. The new peer is told whose
  world the body stands in (`own`, never sent to a player), so it meets only its owner's world, as finding
  120 asks of one it places itself.
- **Changed with it:** a script-placed kill target (finding 481) whose peer died is built again from its row
  instead of being asked for a second time.
- **Not restored:** pets and goods already lost.
- **Proof:** `server/test/petrestart903.test.ts` (peer restart; server and peer restart with the owner away)
  and `server/test/bloodmoon-huntsurvives.test.ts` (the hunter), all seen failing before; Lua runner for the
  tag on the peer. In a browser: s2033, passed on `65b8c54f`, 24 December, 11:42 UTC. Needs a server and peer rebuild (the peer's Lua changed).
