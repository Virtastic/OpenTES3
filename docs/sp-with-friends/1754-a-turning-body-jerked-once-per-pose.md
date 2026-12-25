# 1754: Whoever turned on the spot turned in jerks

- **Where:** `openmw/files/data/scripts/mp/interp.lua` (`sample`), read by `puppet.lua`.
- **What:** the place of a copy glides between the poses the simulator sends (about 20 a second near by, 5 a second further off). Its heading did
  not: it took the newer pose's at once. A guard or a merchant who turns to somebody turned 13 degrees in one picture and stood in the next two, and
  the step of the turning body, whose pace the engine takes from the turn of that one picture, ran for one picture in three. Further off,
  a quarter turn was one jump or two. Other players' bodies the same.
- **And after a greeting:** whoever greets you turns to you on your page alone (the real one goes on as it was). When they walked on, the copy was at the
  real one's heading in the next picture: up to half a turn at once (3 rad in the model, now 0.3).
- **Who:** everybody, most of all on a fast computer; at 12 pictures a second there was nothing to see of it. **Severity:** medium (looks only).
- **Live:** yes, in the build that is live (8093645c).
- **How it was found:** by reading, then in the model of `wasm-build/lua-tests/slowview.lua` (the real scripts against a peer-like stream).
- **Fix:** the heading goes from one pose to the next the short way round, over the same time as the place. No pose is waited for longer than before.
  An NPC's or creature's copy also turns no faster than 16 rad a second, the AI's own fastest turn for a body of speed 200.
- **Measured** in the model, a body that turns to and fro by 86 degrees, 4 rad a second, before and after:

  | Pictures a second | Longest turn in one picture | Pictures in the middle of a turn without any |
  |---|---|---|
  | 60 | 0.23 / 0.08 rad | 205 of 308 / 0 of 299 |
  | 30 | 0.21 / 0.16 | 43 of 140 / 0 of 145 |
  | 20 | 0.41 / 0.31 | 7 of 96 / 0 of 98 |
  | 12 | 0.42 / 0.41 | 0 / 0 |

- **Proof:** Lua runner, the four checks "1754" (the turn at 60 and at 30 pictures a second and the greeting fail on the old scripts). Not seen in a browser.
- **Needs:** engine rebuild (client Lua). **Ticket:** OT3-2840.
