# 1232: one player standing in a doorway kept every NPC in or out

- **Where:** `mwmp/bodypass.hpp` (the rule), `mwphysics/phasefilter.hpp`, `mwmechanics/aipackage.cpp`, `actors.cpp`.
- **What:** a doorway is one body wide, and an avatar on the sim peer is solid to NPCs. Somebody reading or trading there
  stopped an escort, a companion or a shopkeeper on the way home for as long as they stood there.
- **How often:** worked out from the retail rooms (collision meshes, people at random spots). Share of the NPCs' walks between
  their place and the exit that are shut:

  | people standing there | 5 | 10 | 20 |
  |---|---|---|---|
  | Caius's house | 71% | 98% | 100% |
  | Arrille's | 16% | 38% | 65% |
  | Balmora: Council Club | 17% | 27% | 67% |
  | Balmora: South Wall | 13% | 26% | 52% |
  | Balmora: Morag Tong | 8% | 18% | 32% |
  | Balmora: Eight Plates | 6% | 8% | 30% |
  | Balmora: mages' guild | 4% | 8% | 24% |
  | Balmora: fighters' guild | 4% | 7% | 20% |

- **Severity:** high for an escort quest, medium otherwise.
- **Fix:** an NPC still goes round people. One that has stepped aside twice and got nowhere (about 5 seconds) walks past
  players and their companions until it is through. Walls, things and other NPCs stop it as before. Whoever fights or chases
  somebody is still stopped. Blows, arrows and spells land as before.
- **Proof:** `server/test/doorway1232.test.ts`, the engine's own avoidance and `obstacle.cpp` on the host, at a doorway 100
  units wide: with one, ten and twenty people in it 0 of 300 got through before and 300 of 300 now, never into a wall. Where
  there is room beside the person, 13 walks of 300 differ. The physics call itself is read and pinned, not run. Scenario s2118, unrun.
- **Needs:** peer rebuild. OT3-2497.
