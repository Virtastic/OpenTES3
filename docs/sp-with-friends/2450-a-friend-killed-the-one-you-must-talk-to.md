# 2450: a friend you lead killed the one your quest has you talk to, and he stood up again every few seconds

- **Where:** `server/src/core/worldstate.ts` (`wantersOf`, `waitsForHim`), `server/src/server.ts` (`stoodBy`, `lendDeath`),
  `server/src/phase/respawndead.ts` (`until`).
- **What:** two mends together. A friend who only stood by is spared a death their own quest has no use for
  ([1180](1180-friend-lost-the-giver-my-quest-killed.md)). Somebody whose quest has them talk to a dead man gets him back after some
  4 seconds ([1605](1605-the-one-you-had-to-talk-to-was-dead.md)). So the leader of a party, spared the death their friend had just dealt,
  was one who waits for him. He stood up, and the killer, who sees the leader's world, stood before him too: he attacked, was killed,
  stood up, and so on for as long as the leader stayed there. Every time he had his full pack on him.
- **Who:** parties whose leader is at such a stage, with somebody who attacks on sight (Krish, Barilzar, Dandras Vules, Volrina Quarra and others).
  With the killer as leader, or without a party, it did not happen. **Severity:** high: a fight without end for two honest friends, and a way
  to any number of bodies for two others. The live build of 2026-12-09 does not have it (1605 is not in it).
- **How it was found:** the mends of December read together. Run on a874bcad0: four kills of four, dagger and gold on each body.
- **Reproduce:** `wantedrise1470.test.ts`, "finding 2450".
- **Fix:** the death remembers the killers' friends who were there and to whom it does not count (`mates`). For them he comes after the ordinary
  two game hours (four real minutes), as before 1605 and 1470. That holds when the killer leaves the party or logs out as well: otherwise leaving and coming back would be the same way.
  - Strangers' quests get him at once, as before. If he stands up for a stranger, the friends who wait keep seeing the body, or he would attack the killer again.
    That lent death ends after the two hours even if they have stood there all the time (every other lent death ends when they leave).
  - The wait also holds for a friend who still has to kill him (1470) and got no credit for this kill, away from the keyboard: two game hours, not at once.
  - **Not for the friend to whom the leader's room has been lent since** (`[rules] partyTarget`, [1802](1802-the-leader-has-killed-them-already.md)): the room was lent for the very person, and the wait held him back for two hours. For them he
    stands up at once, and once only: the death remembers whose lent room it was (`host`), and whoever falls in the friend's own room stays down the two hours, for a kill as for a talk. With the default, "leader", no room is lent and nothing changes.
- **Left alone:** a friend who was not there when he fell and comes later gets him at once. If the killer strikes him down again beside them, the two hours begin.
- **Proof:** `wantedrise1470.test.ts`, six new cases on the real server; five were red on a874bcad0, the sixth (strangers without a party) holds what must not change.
  Killed three times over: down each time until the two hours are over. Once by the real clock at time scale 30: up after 241 s, and not up again in the
  minute after the next kill. The neighbouring files are green (lent deaths, spared friends, killers' bodies, party kills). Not played in a running game.
- **Needs:** a server (peer image) rebuild; no new table. **Ticket:** OT3-3351.
