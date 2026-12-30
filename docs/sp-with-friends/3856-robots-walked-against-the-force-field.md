# 3856: Ignatius Flaccus's fighting robots walked against their force field and never met

- **Where:** `openmw/apps/openmw/mwmechanics/pathfinding.cpp` (`buildPath`), on the sim peer. Plane OT3-3855.
- **What:** in a room the simulator only holds, people walk by the room's own path grid (finding 1751). Nothing asked whether
  the grid's nearest point lies behind a wall. In Ignatius Flaccus' House in Mournhold all 27 points lie before the force
  field, and the robots stand behind it.
- **What a player sees:** they bet on a robot, the fight is called, and both machines push against the field side by side. No blow
  falls, no robot goes down, and the wager (MS_BattleBots1) stands still.
- **Who:** everybody who takes the wager, alone or with friends. By the same rule anybody who fights or follows in a closed-off
  part of a room without a grid of its own; no other place has been seen. **Severity:** high for this quest.
- **Reproduce:** s2064 (28 December, twice): both robots at y -745 to -763 for five minutes at full health; the field stands at -640.
- **Fix:** where the first leg of the grid's way runs into a wall and the way straight to the end is free (no wall and no door,
  as wide as half the body), the walker goes straight, cut at a cliff as every straight leg is (finding 144). A way whose first
  leg is free is kept, for one ray. The rule is `mwmp/walledway.hpp`. Single player is unchanged: its rooms have a navmesh.
- **Proof:** `server/test/walledway3856.test.ts` (the rule compiled and run, the caller pinned; it failed first). s2064 on the final build.
- **Ships with:** a peer build.
