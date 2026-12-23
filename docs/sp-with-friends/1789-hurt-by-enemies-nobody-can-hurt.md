# 1789: while the simulator was away, enemies hurt the player for real, and nothing hurt them

- **Where:** `openmw/apps/openmw/mwmp/pagefight.hpp` (`onlyShown`), `mwmp/puppets.cpp` (`isOnlyShown`), `mwmechanics/character.cpp`. **Ticket:** OT3-3107.
- **Who:** everybody who is in a fight when the simulator crashes or is restarted, for the 15 seconds and more until it is back (867). The live build has it.
- **How it should be:** nobody can win or lose a fight in that time. The player's blows at an enemy are cancelled, because nobody would count them.
- **What went wrong:** the page gives its copies their AI back, so that people do not stand like statues. The copy still had the fight the simulator had put
  on it, and went on striking, shooting and casting for real at this page's player. In an outage the page's own figure for the player's health is the one that
  counts, so what was lost stayed lost, and a death was a death. The player could not strike back.
- **Fix:** while the character is played online, no blow, shot or spell of anybody but the page's own player is real on the page: it is a picture, as a
  copy's is (1784, 1785). The exceptions are those of finding 1467: a character in the making, and the two rooms of the opening. Single player is untouched.
- **Beside 1904:** that finding is the lost line. It ends the fights of the copies. This one is the lost simulator, with the line up.
- **Stays:** the enemies still walk after the player and swing until the simulator is back.
- **Proof:** `server/test/pagefight1433.test.ts` (the rule, compiled and run; every place that strikes, shoots or casts asks it) and the Lua runner. The syntax gate
  with gcc and clang. Read in the code, not seen in a game. s69 plays an outage, but without a fight.
- **Needs:** engine rebake.
