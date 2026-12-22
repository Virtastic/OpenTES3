# 1144: an enemy kept to the player it could not get at and struck nobody

- **Where:** `openmw/apps/openmw/mwmp/aggro.{hpp,cpp}` (`Table::tick`, `pick`, `probeDue`, `noteActs`), `openmw/apps/openmw/mwmechanics/threat.cpp`.
- **What:** on the sim peer the threat table (OT3-1077) names whom an enemy fights. It looked at the threat alone. Morrowind's own rule, the
  nearest enemy it can fight, was thereby dropped. Two cases:
  - A friend in the air, or in the water before a land creature, with the most threat: the enemy cannot fight them, so by the engine's rule
    it runs away, although the fighter stands beside it.
  - A friend behind the fighter in a corridor, or over a drop, with the most threat: the enemy pushes on towards them, never comes into reach,
    and so never swings, not at the fighter either. The party kills it without being struck.
- **Reproduce:** `openmw/apps/openmw/mwmp/test/aggro_test.cpp` `testReach` (run by `server/test/aggro.test.ts`): for 30 s the enemy
  never once turns to the fighter in front of it.
- **Who:** two players or more with somebody at range. **Severity:** high (fights lose their danger).
- **Fix:** when two or more players fight an enemy, the peer asks four times a second whom it can fight and whom its weapon reaches. Whoever it cannot fight
  is no target while it can fight somebody else. If no blow falls for 3 s while somebody else stands in its reach, everybody out of reach is passed
  over for 5 s; then it tries for the most hated again. Whoever comes into reach counts again at once. An archer or a mage who can shoot keeps
  their target. Alone, nothing changes.
- **Not covered:** guards, pursuits and fights over a crime, which keep Morrowind's own rule. Which walls and corridors are narrow enough was not measured.
- **Proof:** the table by the host test, the engine side by source checks and the syntax gate. That the enemy does not swing at the fighter was read in
  `aicombat.cpp`, not played. `s1933` is written and unrun. Peer rebuild. OT3-2426.
