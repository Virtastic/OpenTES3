# 523: an NPC that walked into a crate or a person could press against it for good

- **Where:** `openmw/apps/openmw/mwmechanics/obstacle.cpp`, `aipackage.cpp`, `aiwander.cpp`; the rule is
  `mwmp/blockedwalk.hpp`. OpenMW's own code (its master has it too, 2026-12-22), run by the sim peer for everybody and by
  the browser in single player and character creation.
- **What:** an escort, companion, traveller, guard or enemy that has not moved for 1.5 s steps aside for a second and goes
  on. Three faults:
  - Seven ways to step are tried in turn, but the one picked was never kept: every walker always stepped left and
    forward. With a wall on its left nothing ended it.
  - Within 192 units of any closed door ahead, a house door included, nobody who can open doors stepped aside.
  - Of several doors within reach only the first of the cell's list was looked at. 100 of the game's 1,128 swinging doors
    have another door that near; the one in the way stayed shut.
- **Reproduce:** `server/test/blockedwalk.test.ts`; in the game, a companion with a crate before it and a wall on its left.
- **Live:** not known; nothing logs a stuck walker except an escort's stall (none in nine days).
- **Who:** everybody with somebody who walks along or after them; more with friends, whose bodies stand in the road.
  **Severity:** high for an escort quest, medium otherwise.
- **Fix:** each way in turn. The door in the way is opened, and only that one keeps a walker from stepping aside. After a
  step it plans its path again from where it is, so a path from before a gate moved is not followed for ever.
- **What a step may not do:** go over an edge (a floor 40 units lower), into water deeper than the walker's waist, or onto
  something that hurts who stands on it (lava, hot oil: by its script). Looked at in every frame of the step, for the
  ground it can reach in two frames; at a brink it stands. Before, nothing was looked at. A step goes nowhere of its own:
  the walker then goes on to where its package ends, so somebody a quest sends or keeps somewhere ends up there. A
  wanderer's step also stays within its distance of home, or gets nearer. Who stands and has nowhere to go never steps.
- **Proof:** the real `obstacle.cpp`, compiled on the host against a small stand-in for the engine, beside the same file as
  it was. A body counts as fallen when its centre is past the edge:

  | 4,000 streets with one to three things in the way and a wall, a drop, the sea or lava on each side | before | now |
  |---|---|---|
  | gets there | 2,323 | 3,764 |
  | stuck after two minutes | 482 | 236 |
  | over the edge, in deep water, in the lava | 1,195 | 0 |

  39 of them got there before and not now (they squeezed past along an edge). Walkers that are not blocked: 2,298
  walks, 751,720 frames, not one frame different. Syntax gate ok. Not run in an engine: the replanning, the wanderer's
  home and the rays on real meshes are read and pinned in the source only.
- **Needs:** peer rebuild; engine rebake for single player and character creation. No scenario of its own yet; s1680 and s1570 walk past
  what stands in the road. OT3-2305.
