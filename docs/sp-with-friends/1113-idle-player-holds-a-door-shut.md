# 1113: a player who stands where a door opens holds it shut for everybody else

- **Where:** `openmw/apps/openmw/mwworld/worldimp.cpp` (`World::rotateDoor`).
- **What:** a swinging door stops when it meets somebody. A player who reads, trades, has the map open or is away from the
  keyboard beside such a door stops it on every other player's screen and on the sim peer, for as long as they stand there. The
  others click and the door stays a hand's breadth open; nobody can get into the room, and an NPC that walks with a player cannot
  either. In the original the only one in the way was you, and you step back.
- **How to reproduce:** two players in a shop with an inner door. B stands on the side it opens to. A opens it.
- **Who:** everybody in houses, shops, guild halls and forts with inner doors, friends and strangers; it can be done on purpose.
  **Severity:** medium. **Live:** nothing logs it.
- **Root cause:** players do not block players (`[rules] playerCollision`, off; finding 688 for the way through a doorway).
  The door asks the physics for every actor it touches and never asked for that rule. It then tells the one in its way to step
  aside, which only an NPC does.
- **Fix (OT3-2314):** while that rule is off, a door swings past another player's body. Your own body still holds a door on your
  own screen, and an NPC still does and steps aside. With `playerCollision` or world pvp on, everybody holds it, as before.
- **After it:** the friend's copy stands where the friend stands, so an open door can be drawn through it until they move; a copy
  with no movement is not pushed (`MovementSolver::unstuck` leaves it), and one held behind the door is put right in 0.7 s (the copy's
  own check). On the friend's own screen the door waits for them to step away and then finishes. On the peer nobody is moved:
  players' bodies are placed where their owners stand.
- **Proof:** source checks in the Lua runner ("finding 1113", failing before) and the syntax gate, g++ and clang, on
  `worldimp.cpp`. **Not proven: the door itself.** s2084 (a shop in Vivec, B on each side of the door in turn) has not been run;
  `s2084plan.test.ts` holds its numbers to the retail data.
- **Ships with:** engine rebake and peer rebuild.

## Idle and busy players: looked at with it (read, not tested here)

- **Hurt:** NPCs and creatures can hurt somebody who has a window open or is away. That is a decision (DECISIONS-V2, OT3-535
  number 4: a menu must not make anybody invulnerable). Other players cannot: no blow lands and no duel can be asked for
  (`busy.ts`), and a friend's or stranger's spell or blast is covered by findings 962 to 966.
- **Moved:** by nobody. Follow, invites and summons are refused while a player talks, fights or is down, and otherwise need
  their own yes.
- **Robbed:** a player's pack cannot be opened or picked by another player. What lies on a trade table is locked.
- **In the way:** their body does not stop a player (688) or take the click meant for the door or merchant behind them
  (578). It still stops an NPC, who walks round it (finding 292).
