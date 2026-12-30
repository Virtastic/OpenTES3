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
- **Dead, or through a door (January, OT3-3409):** the same happened then. With nobody but summons of your own in the fight it goes on now as for the unseen (`onlySummons`): nobody can be lost by it.
- **Hirelings (January, OT3-3409, off by default):** a hireling who fights on then, alone or beside a summon, was left out: the enemy does not strike back and heals after every blow. The simulator cannot tell a hireling from
  somebody a quest needs, and whoever you escort for a quest counts as yours too: an enemy that went on would kill them, for good, with no save to load. Now the server can name who is one, `[aggro] hirelings`, a list of record ids. For
  those the fight goes on as for a summon, and both sides strike. For everybody who is not named, all is as before.
  - **Who there is:** by the scripts of the three games only three carry the game's own mark for a companion with a pack to share: Calvus Horatius, who is paid by the month; Rerlas Mon's pack rat; and the Good Beast of
    Solstheim. The bear is part of a quest (his death writes BM_Beasts 105) and must never be named.
    Rerlas Mon also sells a plain rat, `rat_rerlas`. It has no such mark, but it follows when told to, and no quest asks whether it lives. Not named, its enemy lets go as before.
  - **The price of it:** Calvus can now fall while his player lies dead or is in the next room. That is the original's way too, but there one loads a save.
  - **Advice:** `["calvus horatius"]`, once it has been played; until then empty. The rats are left out: they are bought once.
  - **Not covered:** somebody a Command spell made follow you, and whoever walks with you unpaid: they may be a quest's, so their enemy lets go as before.
- **Proof:** for the hirelings `aggroconfig.test.ts` and `aggro.test.ts`, green on 27 December, red on the code before; no scenario yet. For the rest: the table and the choice by the host test, the engine side by source checks and the syntax gate (g++ and clang). Not played in a running game.
  Peer rebuild. OT3-3310.
