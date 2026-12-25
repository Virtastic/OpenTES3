# 1975: everybody fell another way on every screen, and every third body then jumped to its place

- **Where:** `mwmechanics/character.cpp` (`playRandomDeath`), `scripts/mp/shared.lua` (`fell`), `actors.lua` (`MP_ActorDeath`). New: `mwmp/samefall.hpp`.
- **What:** you and a friend kill a bandit. He falls on his back on your screen and forward on theirs, and lies two body lengths further on. You both stand at the
  body, and see each other loot the bare ground. In a good part of the kills he lies still for a moment and then is somewhere else at once.
- **Who:** everybody, alone or with friends (the jump needs only you and the simulator). **Severity:** medium (looks; looting works from either place). **Live:** the
  random falls, by reading. The jump is not: finding 448's rule is of 2026-12-22 and not in 8093645c, so the jump would have come new with the next release.
- **Cause:** the engine picks one of an actor's falls at random, and a fall carries the body along. The simulator and every page picked for themselves. Finding 448
  lays a body that is more than 128 units from the simulator's beside it once that one lies still: right for who comes late, a jump for who saw it fall.
- **Measured** from the retail animation files, for two bodies that fell from one spot, each by its own pick:

  | Who | Falls | Carried | Apart on average | Most |
  |---|---|---|---|---|
  | People | 5 | 84 to 129 units | 67 | 205 |
  | Beast races | 3 | 112 to 134 | 109 | 245 |
  | Ash zombie | 2 | | 128 | 257 |
  | Werewolf | 5 | | 110 | 249 |
  | Ice troll | 3 | | 96 | 206 |

  34 of the creature models have more than one fall. Over 128 units apart, so moved afterwards: 8 of 25 pairs of picks for people, 4 of 9 for beast races.
- **Fix:** a death says which fall the simulator's body plays, and a copy plays that one. If the simulator has not begun one when it says so, or a body lacks it, the page picks
  one as before. Whoever rises forgets the old one. One small number for each death, nothing per frame.
- **Not mended:** a friend's own body still falls their way on their screen and by chance on yours. Who comes after the death sees the body lie in a pose of their own page's choice, at the
  right place.
- **Proof:** `server/test/samefall.test.ts` (the rule compiled, the way of the number read), Lua runner, the checks "finding 1975" (two fail on the old scripts). That the simulator has
  begun its fall when it reports the death is read in the order of a frame (engine.cpp: what Lua ordered, the scripts, then the actors and `killDeadActors`, then Lua), not seen. Not seen in a game.
- **Needs:** engine and peer rebuild. Either alone changes nothing. **Ticket:** OT3-3166.
