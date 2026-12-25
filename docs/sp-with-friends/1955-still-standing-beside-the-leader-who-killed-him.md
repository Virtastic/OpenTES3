# 1955: the leader had killed him, and on the friend's screen he went on standing there

- **Where:** `actorDeath` in `server/src/core/worldstate.ts` (the death of somebody a quest has brought in).
- **What:** two friends in a party, the leader further on in a quest than the friend. The leader kills somebody whom the quest
  has brought into the world and whom the friend still needs (Hroldar before the gate of Fort Frostmoth, CO_9a). The friend strikes no blow. By finding
  [1180](1180-friend-lost-the-giver-my-quest-killed.md) the friend should see him fall and lie there, and have him alive in their own story afterwards.
  The second half was right. The first was not: the friend's page was told nothing at all, and he stood there, moving, until the friend left the place.
- **How to reproduce:** s2123, VERDICT 1273. Both have CO_9a, the leader at 70, the friend at 10. The leader kills Hroldar.
- **Who:** a party in which one is behind, with somebody a quest switches on. Those who always stand in the world die in a private fight, where
  this was right already. **Severity:** medium: nothing is lost, but the two see different things, and the friend can talk to a man who is dead in the world they stand in.
- **Since when:** never in the live build. There a friend beside the leader took the death (1180 is not live).
- **Root cause:** who has no share in such a death was passed over without a word. That is right for a stranger, in whose own world he
  lives on. A friend stands in the leader's world, where he is dead. Until finding 1483 the leader's death at least took him off the friend's screen after eight
  seconds; since then a body stays where it fell, and the server took it that the friend had seen him fall.
- **Fix (OT3-3111):** whoever has no share in the death but stands in the world of somebody who has, is shown it, like the friend of finding 066.
  They get no count, no script of his death and no stage from it.
- **Proof:** `server/test/spared1955.test.ts` on the real server: the friend sees him fall, keeps count 0 and stage 10, and has him back after leaving the
  party (failed before, with the same server log lines as the run of s2123); a friend on the same step shares the kill, a stranger who needs him sees him stand, as
  before. 51 neighbouring tests (1180, 1182, 1482, 631, 1006) unchanged. s2123 has not been played again.
- **Ships with:** a peer image build (server only). No engine rebake.
