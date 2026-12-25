# 1916: The arm of another player stayed raised

- **Where:** `openmw/files/data/scripts/mp/puppet.lua` (`showSwing`).
- **What:** the raised weapon of a blow is held until its owner lets go, and the blow then ends it. Four things came between, and nothing else ended it:
  1. they readied magic with the weapon raised: the release then counted as a cast's;
  2. they took a weapon of another kind: the blow was played in the new weapon's group, and the bow stayed drawn;
  3. they were killed with the weapon raised: they stood up again with the arm in the air, if the release never came;
  4. the simulator went away, or handed the actor over, while the arm was up: the body went on under its own AI with the arm raised.

  A copy that went out of view, or was let go, with the arm up also showed a blow that nobody struck when it came back.

  The arm stayed so until their next blow with a weapon of the same kind.
- **Reproduce:** hold the attack with a sword, ready a spell, let go; look at it on a friend's screen.
- **Who:** everybody who fights beside others. The copies of NPCs go through the same code. **Severity:** medium (looks only).
- **Live:** yes, in the build that is live (8093645c), by reading.
- **Fix:** the group that is held is remembered, and ended by a release in the spell stance, by the next blow of another group, by getting up after death, by going out of view and by being let go.
- **Proof:** Lua runner, `slowfriends.lua`, the checks "1916" on the real `puppet.lua` with the engine's animations as a stand-in (failed before). Not seen in a running game.
- **Needs:** engine rebuild (client Lua). **Ticket:** OT3-3056.
