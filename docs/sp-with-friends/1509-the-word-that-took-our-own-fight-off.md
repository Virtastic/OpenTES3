# 1509: a line that begins a fight and changes the speaker's Fight could lose the fight on the way

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`MP_ActorDisposition`, the rule of finding [1304](1304-a-fight-that-ended-while-you-were-out.md)).
- **What:** you choose the answer that ends in a fight, and the other one just stands there.
- **Why:** two fixes together. The page claims a fight of its own conversation when the copy's script next looks, once a second (`companion.lua`). The same line
  often changes the speaker's Fight as well; that goes to the simulator, and its answer names what the speaker does there: nothing yet. Since 1304 such an
  answer takes a fight off the copy. If it came before the look, nobody ever claimed the fight.
- **Who:** the talker, alone or with friends. **Severity:** low. 272 of the 343 retail lines that begin a fight change such a setting too, but the answer has to come within the second,
  and where the new Fight is high the simulator's own speaker attacks by itself.
- **Reproduce:** `wasm-build/lua-tests/run.lua` "finding 1509".
- **Fix:** the rule of 1304 leaves whom we are talking to, or were a moment ago (4 s), alone.
- **On the live server (8093645c):** no; 1304 is not live yet.
- **Proof:** the runner's check failed before and passes now. The race itself is read, not seen in play. Needs an engine rebake.
