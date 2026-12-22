# 701: a player was killed by a crusher that was up on their screen, and burned in oil under a bridge they stood on (OT3-1942)

- **Where:** `World::hurtCollidingActors` / `hurtStandingActors` (`mwworld/worldimp.cpp`), the scripts
  `collide_damage_kill` (4 dicers in the Outer and Inner Flooded Halls, the tenderizer in the Dome of Kasia),
  `collide_damage_100` (2 spike beds, Hall of Delirium), `SothaHotOil` (Dome of Udok) and `lava`; the class rule in
  `server/tools/scan-quests.mjs`.
- **What:** the scripts are world class, so the sim peer hurt everybody by its own copy of the room. Two things in that
  copy are not what the player sees:
  - **The crushers swing on each engine's own clock.** Their blades, collision included, are NIF controllers that play
    by themselves (`NiBSAnimationNode`, auto-play) on the frame time since that engine started
    (`SceneUtil::FrameTimeSource`), one turn every 4 s. The peer started hours before the player, so the two swings are
    out of step by anything up to 4 s: walking through under a raised blade was death (9,999,999 a second), and walking
    into a falling one did nothing.
  - **The bridge over the oil is the puller's own.** The oil lever is client class (like the lever-doors of finding
    178), so the bridge comes down on the puller's client only. While they walk, each pose puts their body on the peer
    back at bridge height; when they stand still no pose comes, the body falls about 290 units onto the oil and burns at
    20 points a second. The put-back of OT3-895 starts at 300 units, so it never helped.
- **Reproduce:** (a) Sotha Sil, Outer Flooded Halls: walk under the dicer right after it has swung past. (b) Dome of
  Udok with 100 Strength: pull the lever, walk to the middle of the bridge, stand still.
- **Who:** every player on the Tribunal main quest (TR_SothaSil); the halls and domes are on the way to Sotha Sil.
  Alone or with friends. **Severity:** high (death with nothing on the screen to explain it).
- **Root cause:** a hazard was judged where the body is simulated, but under the placed-avatar model the body is where
  the owner's game says, in a room only the owner's game shows.
- **Fix:** a hazard is judged like a fall (`mwmp/hazard.hpp`). Each client hurts its own player, by what it shows, and
  claims the loss through the fall's channel (`recordFall` -> `hp.fall`, which the server takes only while the peer
  places the avatars). The peer hurts every other body and no placed avatar. A client never hurts a friend's or a
  creature's copy. The scripts run on both sides: the scanner classes a script that only hurts (and does what an
  ambient one may) as `both`, reason `hazard`. A hurting script that does more, such as a switched trap, stays the
  peer's and still hurts the players there, so an old table or a mod loses nothing.
- **Also better:** the hit flash and sound now come from the player's own engine, as in single player.
- **What it costs:** a modified client can ignore lava and crushers, as it already can a fall. Under this model it could
  declare a pose ten units above them anyway.
- **Not changed:** the body on the peer still drops from the oil bridge while its owner stands still, so creatures
  there may lose their target's place. No damage comes of it.
- **Proof:** `server/test/hazardowner.test.ts` (the rule compiled with g++ and run; both commands go by it; the four
  retail scripts are `both`/`hazard`: that case failed before) and `questscan.test.ts`. syn-hooks g++ and clang ok.
  Read, not measured: the swing offset between two running engines, and whether the spike beds' collision moves.
- **Needs:** engine rebake, peer rebuild (engine and tables). Scenario s1951, unrun.
