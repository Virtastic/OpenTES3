# 144: Dagoth Ur walked off Akulakhan's walkway into the lava, so the final fight was skipped

- **Where:** `openmw/apps/openmw/mwmechanics/aipackage.cpp` (`AiPackage::pathTo`, the straight
  legs); the new `openmw/apps/openmw/mwmp/ledgeguard.hpp`. OT3-1611.
- **What:** in Akulakhan's Chamber the sim peer's Dagoth Ur (`dagoth_ur_2`, shared and peer-owned)
  chased a player who was standing at the Heart. He walked off the walkway and fell about 3,000 u
  into the lava (z -3263, between his PositionCell spot (-40,2590,-180) and the Heart at
  (-12,3870,-270)), and died of the fall. Nobody hit him: there is no "hit on peer ... by
  dagoth_ur_2" line, and `world.kill` is "by simpeer-world". He died about 30 s after
  LorkhanHeart's PositionCell put him on the walkway.
- **How to reproduce:** s963 on 2cdbf4ea (try 2) and f694ab05 (try 1). See
  `~/opentes3-work/logs/sweep-2cdbf4ea.out` and `proof-f694ab05.out` (look for "FINDING:
  dagoth_ur_2 died before A's blows by falling"), and the a1 server log in the sweep worktree.
- **Who:** anyone who reaches the end of the main quest. The first player to do so in a world
  loses the fight with Dagoth Ur, and so does everyone who shares his shared death until the 2 h
  reset.
- **Severity:** medium. The game is not broken. EndGame depends only on `HeartDestroyed` and the
  door detectors (DagothUrCreature2 lets him die once the Heart falls, and EndGame sets his
  health to 0 anyway), so journal 20, DestroyBlight -1 and the Red Mountain sky still came when A
  walked out. The run's later checks all passed. What is lost is the climax of the game.
- **Vanilla:** a vanilla Dagoth Ur can die of a fall once `HeartDestroyed` is 1 (his script caps
  him at 200 health). Before that, it restores him to 1000 every frame. LorkhanHeart's
  `"dagoth_ur_2"->PositionCell -40 2590 -180 320` and `StartCombat Player` put him on the walkway
  in front of the single player, who is standing on the same walkway, so in vanilla he never has a
  reason to step off it.
- **Root cause:** `pathTo` plans over the navmesh. When the plan stops short of the target
  (a partial path: the target is off the walker's navmesh), it appends the target itself as a last
  straight leg "to try to get to where you want to go". When no plan can be made at all (no navmesh
  yet for this agent's size, start or end polygon not found), it takes a straight path to the target
  (this fork's `buildPathByNavMesh` fallback). Neither leg checks the ground. The shortcut checks the
  ground at only one point ahead, and once that check fails it hands the walk over to the plan and
  then to this leg. A's avatar on the peer was placed at (48,3870,-250), 60 u from the Heart's
  centre and off Dagoth Ur's navmesh. A party, snaps and an avatar the peer only follows put targets
  off the mesh far more often than one desktop player does.
- **Fix:** `MWMP::LedgeGuard` (header only, no engine dependencies) walks a straight leg in 64 u
  steps, at most 64 samples. At each step it casts a ray down (the water surface counts as a floor)
  and cuts the leg at the last step before a drop deeper than 300 u, or before a step with no floor
  at all. `pathTo` applies it to both legs, for walkers only: flyers, swimmers and levitating
  actors are left alone, as are leg starts with no floor under them. The walker stops at the edge
  facing its target, as a pathgrid walker would. Banks, stairs, slopes and steps up are walked as
  before.
- **Proof:** `server/test/ledgeguard.test.ts` (host c++ driver `mwmp/test/ledgeguard_test.cpp`,
  18 checks, including the walkway in this chamber, plus a source pin on `aipackage.cpp`) is 2/0.
  On the old code it is 0/2. The edited `aipackage.cpp` passes a host `g++ -fsyntax-only`. The
  harness proof is s963 (unrun with this fix): the fall stays a FINDING there, so the scenario fails
  if he falls again.
- **Rebuild:** engine and peer (C++ in mwmechanics, shared by the browser and the sim peer).
- **Also:** s963's keep-alive now refills A whenever A is below 85%, checked every 400 ms. Before,
  it refilled only on a 2 s tick. This changes the scenario only.
