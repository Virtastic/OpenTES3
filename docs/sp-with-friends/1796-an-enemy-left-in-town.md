# 1796: an enemy led far away and left there stays for good

- **Where:** `openmw/files/data/scripts/mp/strayhome.lua` (new), `actors.lua` (`strayFight`, `strayTick`), `[rules] strayMonstersGoHome`.
- **What:** the engine walks a creature back to where its fight began, but only within 7168 units of it and in the same place
  (`aitravel.cpp`, as the original). One led further, or through a door, stays, and the server files it there (finding 048), through
  restarts, until somebody kills it. In single player that is your own doing. Here one player can leave an enemy in front of the
  first shop for everybody.
- **Who is affected:** whoever comes by, new characters most. **Severity:** medium.
- **Reproduce:** let an enemy chase you more than 7168 units, outrun it, come back later.
- **A decision, so a switch, off unless set:** OT3-418 says no tagging, and a report for whoever leads enemies onto others. The maintainer said yes to building this one (24 December); turning it on for
  players is asked separately.
- **With the switch on:** a minute after its last foe the enemy goes back to where its fight began.
  - Nobody within 8192 units of it or of that place (further than a client draws an actor): it is put there at once.
  - Somebody near it: outdoors it walks that way, 6000 units at a time, until nobody is. Somebody near its place, or a way through a
    door: it waits.
  - Never one that is fighting, one the engine walks back itself, one with a script, a summon, a follower, a private copy, or one that a
    script moved in the middle of its fight (beside its player too). Nor one that follows or leads anybody, is commanded by a player, is on a walk a script began, or was ever sent or set on somebody by a quest's order. Only what attacks everybody on sight (base Fight 80 or more).
- **Limits:** the place is kept in the simulator's memory. After its restart an enemy already led away stays until it is led again. In a
  part of the world with no players the enemy stands still; it goes when somebody comes near that part again.
- **Proof:** Lua runner ("finding 1796"), `server/test/strayhome1796.test.ts`. **Not played:** to be seen is that it walks well with
  the engine's own paths, and that the server's record of it (finding 048) is cleared on a real simulator.
- **Needs:** server and peer build. Written in December (8257c74c7), brought over in January; the last line of who is left alone is new. OT3-2972.
