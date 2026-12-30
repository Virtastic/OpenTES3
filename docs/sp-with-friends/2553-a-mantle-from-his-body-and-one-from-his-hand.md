# 2553: the leader killed Tymvaul, and the friend who still had him alive got his mantle twice

- **Where:** `payCapturedDeath` in `server/src/core/worldstate.ts` (who is owed what a quest's dead carried).
- **What the player sees:** the leader and a friend stand in Rimhull. The friend was away for a step and is behind in "Tymvaul in the Well". The leader kills Tymvaul. The friend gets the Mantle of Woe "from the body". Later, in the friend's own game, Tymvaul is alive,
  is talked round, and hands them a second one. One thing too many, nothing lost.
- **Root cause:** a party member is shown the leader's world. Whoever saw him dead there was owed what he carried, also when the death was not theirs. [1006](1006-friends-kill-asked-too-late.md) had added the right question (is he dead in their **own** story?) beside the old one instead of putting it in its place.
- **The ticket had it a little differently:** the friend was not offline at the kill. They had been away for an earlier step (over 10, 20, 30 or 40) and stood beside the leader again when he fell.
- **Who:** a party member behind the leader, beside the death of somebody whom a quest has changed in the leader's world and who carries a quest's thing. **Severity:** low.
- **Fix (OT3-3433):** only whoever holds the death in their own story is owed what the body carried. A friend who shares the kill gets it as before. For the other one he is alive, with the thing on him.
- **Proof:** `friendcopykill.test.ts` (real server, made-up tables): "an actor only the leader's quest shows", with and without the base world holding him, both join orders. `friendreward.test.ts` plays BM_Tymvaul with the friend gone over each step on the retail tables, and no longer allows the second mantle. Not played in a browser.
- **Needs:** peer image (server).
