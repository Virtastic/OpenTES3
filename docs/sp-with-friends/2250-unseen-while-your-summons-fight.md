# 2250: you turned invisible while your summons fought, and the enemy healed to full every ten seconds

- **Where:** `openmw/apps/openmw/mwmechanics/threat.cpp` (`chooseTarget`), `openmw/apps/openmw/mwmp/aggro.{hpp,cpp}`, on the sim peer.
- **What:** an enemy keeps one entry for each player's side, the player with their companions and summons, and judged that side by the
  player's own body alone. After ten seconds of invisibility the whole side was dropped: the enemy stopped fighting the summon or companion that
  was striking it and, with no other player in the fight, forgave everybody and healed to full. The next blow began the fight again, for ten seconds
  more. With a friend in the fight nothing was healed, but the enemy let your summon strike it and did not answer. In the original the summons
  fight on, and are fought, whether you can be seen or not.
- **Also:** of the bodies of one side the enemy went for the nearest, not for the nearest it can fight as in the original: for the player with
  a strong Chameleon or in the air, with the companion right in front of it.
- **Reproduce:** `openmw/apps/openmw/mwmp/test/aggro_test.cpp` `testPetGoesOn` (run by `server/test/aggro.test.ts`): judged by the player alone the
  entry is gone after ten seconds; with the creature counted it stands for the whole 30 s.
- **Who:** everybody who turns invisible with a companion or a summon in the fight, alone or with friends. **Severity:** medium. Live has it.
- **Fix:** the side stands while you are unseen, as long as a creature of yours and the enemy fight each other there and blows fall. With no blow for
  ten seconds (one of them stuck behind a wall) it is dropped as before. Of several bodies of one side: one that can be fought first, then the
  nearest; somebody hidden counts as one that cannot, so that the choice does not change from frame to frame.
- **Still open, for after Christmas:** the same happens while you lie dead or have gone through a door and a summon or hireling fights on: the enemy
  does not strike back and heals after every blow. Left as it is on purpose. Whoever you escort for a quest counts as yours too, and an enemy that
  went on would kill them; they are dead for good, and there is no save to load. A mend must cover summons and hirelings only.
- **Proof:** the table and the choice by the host test, the engine side by source checks and the syntax gate (g++ and clang). Not played in a running game.
  Peer rebuild. OT3-3310.
