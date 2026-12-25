# 1866: after the fine was paid, the witness and your companion or summons went on fighting, to the death

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp` (a witness hears of a paid fine), on the simulator; `openmw/files/data/scripts/mp/actors.lua` (`noteCrimeFoe`).
- **What:** you steal something in a market street. A townsman who sees it goes for you, your companion goes for him. A guard comes, you pay. The townsman turns away from you, and he and
  your companion fight on until one of them is dead: a hired or escorted person of yours, or a townsman whom everybody there then misses for three game days. The same with a
  summoned creature. And a friend of your party who had come to help is worse off than you: that was no crime (finding 1615), so they owe nothing, and there is nobody
  they could pay for peace.
- **Why:** the original ends the whole fight there (`Actors::stopCombat`: the witness and those on his side against everybody they fight). Here a fine is one player's, so the
  simulator ended the fight with that player's body and with nothing else. For a theft, which the thief's own page judges, the engine did not even know that the fight was
  about a crime; the scripts asked for the same thing, the one body.
- **Who:** everybody with a companion, an escort or a summons, and friends who help each other. **Severity:** medium. **Live:** 8093645c has it, by its source. Nobody has reported it.
  Through a door the fight ends by itself (finding 875's rooms), so a shop is safe once you have left it.
- **Fix:** the witness and those on his side stop fighting everybody on the payer's side, and the other way round, and none of them remembers whom they struck last, or the
  companion would begin again within a second. A friend of the party is let go too if they owe nothing (`playersides.hpp` `fineEndsFight`). Who owes for a crime of their own pays their own
  fine, and a stranger's fight is a stranger's. A fight over a theft is filed with the thief in the engine now (`mp.noteCrimeFight`), and so is a guard's walk to an arrest, for the case that they resist.
- **Proof:** `server/test/playersides.test.ts` (the rule, compiled with the host compiler) and the Lua runner (what is filed; that both ways a fine reaches a witness end the
  whole fight), both red before. That the companion stops is read in the engine's code, not played.
- **Needs:** peer rebuild (C++ and its Lua). **Ticket:** OT3-3196.
