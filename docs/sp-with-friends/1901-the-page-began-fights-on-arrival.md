# 1901: at every login, door and teleport the page began fights of its own before the simulator had spoken

- **Where:** `mwmp/pagefight.hpp` (`judgesOwnFights`), `mwmp/puppets.cpp` (`judgesItsFights`), `mwmechanics/actors.cpp` (the aggression check, the
  guards' pursuit).
- **Who:** everybody who arrives where somebody hostile can see them, or, with a bounty, where a guard can. **Severity:** high: it is what players
  describe as "people yelling or getting attacked, then there is nothing".
- **Ticket:** OT3-3005. The rest of what finding 1433 mended.

## What the player notices

You come in. An enemy shouts at you, the battle music starts. A second later it is all gone and the enemy stands there, or fights somebody else.

## Cause

The page starts no fights for a body that is marked as the simulator's (finding 1433). The mark comes with the simulator's first word on the cell, with a
first pose, or with a sweep once a second: a round trip to a second after the cell is there. An actor looks for somebody to fight in its first
quarter of a second (`actor.hpp`, `mEngageCombat`: the first look is due at 0 to 0.25 s, then once a second). So the page's own look came before
the mark nearly every time. Whoever is hostile got a fight with the player, said their attack line, and the music followed. When the mark came, finding 1433
took the fight away again. A guard set out after a bounty in the same way.

On a slow computer the mark takes a few frames more, and each frame is longer: the shout and the music last longer too. A login is covered by the silent
loading screen (finding 580) for at least a second and a half after the world is ready; a door and a teleport are not, for their screen is heard.

## Fix

The page does not wait for the mark, as finding 1467 has it for blows and spells: it knows before the first cell loads whether somebody simulates this
world. If so, it judges nobody's fights. The page still does it while a character is made, in the two rooms of the opening, when no simulator is there,
and in single player.

## Is a real attack held back?

No more than before. A fight the simulator begins is told at once, with the enemy's line. One that was on already when you came is told
again 1.5 s after you came (finding 536). The page's own guess was never the attack: nobody struck because of it.

## Proof

`server/test/pagefight1433.test.ts`: the rule, compiled with the host C++ (failed before), and who asks it. The syntax gate passes. Found by reading; not
heard in a game. Needs an engine rebake. In the live build of 9 December it is worse: there the page's look also runs after the mark.
