# 1525: the sneak sign said hidden and the simulator had you noticed

- **Where:** `openmw/apps/openmw/mwmechanics/mechanicsmanagerimp.cpp` (`awarenessCheck`), `mwmp/steadyroll.hpp`.
- **What:** whether an observer notices a sneaking player hangs on a number the observer rolls and keeps for five seconds. In
  the original the sneak sign, the critical blow from behind and the enemy who attacks all use that one number. Here the
  page rolled one for the sign, and the simulator another for the blow and for who attacks. You sneak up, the sign is
  there, you strike, and the blow is an ordinary one; or the bandit turns round and attacks with the sign still showing.
- **How often:** with a chance of 60 in 100 to stay unnoticed, 40 of 100 blows struck under the sign were ordinary ones (the two
  numbers have nothing to do with each other); the worse the Sneak, the more often.
- **Reproduce:** `server/test/awareroll1525.test.ts` (the rule compiled, two engines 120 ms apart). In the game: sneak behind a
  bandit until the sign shows and strike, ten times.
- **Who:** everybody who sneaks, alone too. **Severity:** high for a thief or an archer.
- **Fix (OT3-2739):** the number comes from who looks and the server's clock, the same on the page and the simulator; each
  answer to a ping tells the engine that clock. It still changes every five seconds, at another moment for each kind of
  observer. Two bandits of the same record share it. Without a server the game rolls as before.
- **What stays:** the five seconds may end between the look at the sign and the blow (under 3 of 100 in the test), and the
  sign is looked at once a second, as in the original.
- **On the live server (8093645c):** yes.
- **Proof:** the test above and a check in the Lua runner for the clock; C++ syntax gate. Engine rebake and peer rebuild, and
  both are needed: with only one of them new the two roll apart as before. No game has run.
