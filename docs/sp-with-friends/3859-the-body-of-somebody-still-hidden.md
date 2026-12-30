# 3859: the body of somebody who is not there yet stayed on a friend's screen

- **Where:** `server/src/phase/facts.ts` (`factDelta`).
- **What the player sees:** they have killed somebody and stand beside the body. They join a friend in whose world that person is still hidden (a quest has to bring them in). The body stays
  on their screen, though the world they now see has nobody there.
- **Who:** friends who help with a quest they have just done themselves. **Severity:** medium: nothing can be taken from the body, and it goes at the next visit.
- **How it was found:** s2192 (28 December): the leader's game had hidden Feruren Oran, and his body was still on the friend's screen 22 s after they joined.
- **Cause:** a character's own kill and a hidden person both read as "not shown", so the page was told nothing. But a body stays lying where its killer saw it fall (OT3-269).
- **Fix:** from dead in the one world to hidden in the other, the page is told to switch the person off. A page that shows no body does nothing with it. When the leader's quest brings the
  person in, they stand up alive (finding [1485](1485-the-boss-you-had-killed-lay-dead-in-the-leaders-fight.md)), and whoever goes back to their own world has the body again.
- **Proof:** `server/test/bodyhidden3859.test.ts` (the rule, and two players on the real server; both failed before). s2192 has to pass on the final build. Server only.
- **Ticket:** OT3-3858.
