# 445: a cell the sim peer lets go loses its creatures' names

- **Where:** `server/src/core/worldstate.ts` `authorityLeave` -> `purgeNamedActors`, `authorityEnter`,
  `sweepPrivateSpawnsOnly`; peer Lua `objects.lua` `MP_WorldCellState`, `actors.lua` `trackNamed`.
- **What:** a levelled-list creature, a summon or a script's spawn exists on the sim peer's engine only;
  the server names it and every client builds its copy from that name. The peer lets a room go the moment
  its last player leaves, and the eight cells around a street two minutes after everyone is indoors. Its
  engine keeps the creatures of an unloaded cell (as the retail game does), but the server deleted their
  names at every release.
  - **Indoors:** the peer does not hear a delete for a room it no longer holds, so it kept the old
    names. Back in the room it streamed creatures under names no client had: **nobody could see them, and
    they still attacked.** The same for a private spawn (a Dark Brotherhood assassin) swept from a room
    nobody was in: its body stayed on the peer.
  - **Outdoors:** the delete did reach the peer (the cell the players' door is in is still held beside
    it). It removed its own creatures, and the lists rolled again two minutes later: **what a player had
    just killed stood alive again, and its corpse was gone with the loot**, instead of after the 72 h
    (or paced, OT3-641/664) respawn.
- **Reproduce:** clear a sewer room of its ghosts and an archer except one, step next door, step back.
  Or: kill a mudcrab outside a town, spend two minutes in a house, come out.
- **Live evidence (nine days, about 43 sessions):** `world.named_actors_purged` 427 times (976 creatures;
  10 of them interiors). Old Mournhold sewers: five spawns named, five purged on leaving, back 77 s later
  with no new spawn while 59 pose batches were sent for the room. Shulk Egg Mine: nine, two players. A
  mudcrab killed near -4,-9 was purged 3 min 37 s later and fresh ones stood there 98 s after that.
- **Who:** everyone, alone or with friends. **Severity:** high.
- **Cause:** the purge was written for a peer that is gone (its engine and its bodies with it) and ran
  for a peer that only let the cell go.
- **Fix:** a named actor's row says which peer session's engine has the body (`engine`, never on the
  wire). A release by a connected peer keeps the rows. They go when that engine is gone: at the peer's
  disconnect (in every cell it held last, also those it had let go), and, for rows of an earlier process,
  when a peer takes a cell nobody holds. The death and the loot rows of a purged body go with it. A delete
  from the server's side now always reaches the sim peer. The peer tracks its own named bodies again when
  it takes a cell, so one that went meanwhile (its list rolled again after 72 h, a summon that ran out) is
  deleted for everyone, and one that stands in another cell is told as a crossing.
- **Proof:** `server/test/namedactorskeep.test.ts` (4; the return to the room failed first with no names,
  the private spawn's failed with the peer told nothing), `peergates.test.ts` changed to the new rule, Lua
  runner (3 checks "445", failed first). Needs a **server rebuild and a peer rebuild** (client Lua files
  shared with the browser: ship the engine bake with it). Not seen in a running game yet. OT3-1839.

**Game proof:** s2150 (not run by the harness yet). It needs the sim peer: the undead of Samarys Ancestral Tomb must be there again after
the room was let go.
