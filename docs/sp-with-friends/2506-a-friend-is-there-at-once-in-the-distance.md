# 2506: a friend is there at once in the distance

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp` (`updateVisibility`), `mwmp/farfade.hpp`. OT3-3299, from [`what-appears-late.md`](../graphics-overhaul/what-appears-late.md), section 3 (pass 351).
- **What the player sees:** on mid and high, outdoors, another player appears whole from one picture to the next, 8,192 units (117 m) and more away, 10 to 15 points high.
- **Who:** everybody on mid and high. On low the edge of the land covers it. **Severity:** low.
- **Cause:** other players are drawn as far as the land is and fade over its last tenth (finding [1512](1512-friend-vanishes-past-the-actors-range.md)): from 11,059 units on mid, 22,118 on high. Their body is made only when their cell touches ours, which is nearer.
- **Fix:** a player who is first drawn past the range in which everybody is drawn fades in over half a second. It goes by the player, not by the body: a body built anew for new clothes stands for somebody who was there a moment ago, and does not blink. Who comes into view near by, out of a door, is there at once as before. Somebody who gets one of the far places in a crowd fades in too.
- **The other way, OT3-3725, off (`?farleave=1`, `[Game] web far players leave`):** in a crowd somebody who loses their far place to a nearer player was still gone from one picture to the next (low: past 51 m, five places). With the switch they fade out in half a second and come back the same way. Same test file; two films by `S2189_FILM=1`. Not run, not played.
- **Proof:** `server/test/farfade3299.test.ts` plays `updateVisibility`, cut out of the engine, frame by frame. Not run yet. **Not played: unproven.**
- **Needs:** an engine rebake (C++).
