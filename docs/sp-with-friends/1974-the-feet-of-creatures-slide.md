# 1974: the feet of walking and running creatures slide on the page

- **Where:** `mwmp/puppetgait.hpp` (OT3-1082), `mwmechanics/character.cpp`.
- **What:** in the original a creature's body goes on in surges, in step with its legs, so the foot on the ground stays where it is. A copy glides at the
  gait's average pace while its legs surge, so the planted foot slides to and fro under it. People do not: their gait is played at the pace the body has, and is even.
- **Who:** everybody, with every creature that walks. **Severity:** low (looks only). **Live:** yes, by reading 8093645c. Not looked at.
- **Measured** from the retail animation files: how far the even body is off the surging one within one stride, from the one end to the other, at a run:
  kwama worker 65 units, daedroth 50, storm atronach 46, nix-hound 45, alit 43, frost atronach 42, kagouti 37, guar 35, wolves 33, durzog 31, steam centurion 26, rat 23.
  At a walk: alit 28, guar 23, kagouti 21.
- **Why it is so:** the simulator's creature surges at its own moment of the stride and the copy's legs are at another. With the copy's own surges on, a kwama
  forager's body was a leap away from the real one (95 units at p90, s171).
- **Mended (OT3-3165), not yet run:** the simulator says in each creature's pose which gait it is in and how much of the stride is over. The pose is no
  longer than before: the byte of the speed, which no page reads for an actor, and free bits of the counter (server/PROTOCOL.md). The copy plays the same gait,
  its legs a little faster or slower (half to twice the creature's pace) until they are at the same moment (`mwmp/stride.hpp`), and it goes along with the surge
  whole, up to three times the pace of its gait instead of 1.25. In the moments in which the body stands between two surges it stays in its gait. People,
  whoever swims or flies, and creatures so far off that their poses come seldom are as they were. An older page or an older simulator: as before.
- **After review:** poses more than 0.12 s apart say nothing of the stride, and the copy then went by the run flag, which is a guess: where the two differ, each hole
  in the line changed the animation and began the stride anew. The gait last told now goes on for 0.3 s.
- **To be seen:** creatures of a neighbouring cell, whose poses come thinned to every third, get no stride and move as before this mend.
- **Tests:** `server/test/stride3165.test.ts` (the pose packed and read, the rule of the speed), Lua runner `otherplayers.lua` "OT3-3165" (a creature in waves and one
  in leaps: how far the foot goes to and fro). Needs the engine image and the peer image; s171 must run with it.
- **Unproven:** nobody has looked at it. What is left of the sliding is an estimate until it is filmed.
- **Ticket:** OT3-3165.
