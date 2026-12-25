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
- **Not mended.** Showing the surges in the picture alone (as finding 1970 does for the dancers) would be cheap, but the copy also follows the simulator's surges, which
  come through its stream, so the two would add up as often as they cancel. It needs the page's stride in step with the simulator's, which means its moment in the pose.
  Not for the Christmas release.
- **Ticket:** OT3-3165.
