# 634: an NPC told to walk, wait, and walk the same leg again stood for good

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`orderRepeated`, the client) and
  `server/src/core/scriptorders.ts` (the `recent` repeat check, the server).
- **What:** a client-class script's order to a shared NPC is relayed to the sim peer. An order equal to
  one given less than ten seconds ago was dropped as a repeat (scripts order the same thing every frame),
  even when a different order had come between the two. Walk, wait, walk again became walk, wait.
- **Which quests:** `trackerScript` (BM_BearHunt, the werewolf hunt with Rolf Long-Tooth): the three
  hunters stop (`AiWander 0`) when the player falls more than 500 units behind Rolf and get the *same*
  `AiTravel` when the player is back beside them. The script gives each leg once and then waits for
  `GetAiPackageDone`, so the hunt stopped there. `lookoutScript` (Fargoth's night walk), `karrodmovement`
  (Tribunal's throne room) and the Raven Rock assassins' stop-and-start fights have the same shape.
- **Reproduce:** follow the hunters, fall 500 units behind for a few seconds, catch up. In tests: order
  travel, wander, the same travel within ten seconds: the peer got two orders.
- **Who:** anyone, alone or with friends. **Severity:** high for BM_BearHunt: at 500 to 512 units the
  script flickers between the two every frame, so an ordinary follower meets it.
- **Root cause:** a repeat was recognised by what the order says, not by what the actor was last asked.
- **Fix:** for the kinds that set a state (an AI package, combat on/off, an absolute AI setting) an order
  is a repeat only while nothing else was asked after it. On the server a returned-to order settles for
  half a second first, so a flicker costs one order and ends in the last one asked, and over the
  six-a-minute bound it waits instead of being lost. A friend's copy of the script that runs a moment
  behind the first still changes nothing. On the client the memory is per actor, not per package.
- **Proof:** `server/test/scriptorders.test.ts`, two `finding 634` tests, and the Lua runner's `finding
  634` check; all three were seen failing without the fix. Needs an engine rebake and a peer rebuild. Not played. Plane OT3-2049.
