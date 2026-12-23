# 1603: at the end of an escort beside the leader, but away from the keyboard: no credit, and the NPC gone too

- **Where:** `server/src/phase/escort.ts` (`orderOnEscorted`).
- **What:** whoever has not touched a key for five minutes is credited no quest step. Where an escort arrived, the friend's quest stayed open for
  that reason, but the walk was ended for them as well. Finding 1600 kept it only for a friend who was out of sight.
- **How to reproduce:** two friends on one escort arrive together, one of them five minutes without a key or a click. The leader's quest goes on.
  The friend comes back to the keyboard: their quest stands where it stood, and the NPC stands there and does not follow.
- **Who:** a party member on the quest who is there at the arrival but idle, or whose credit is refused for another reason.
- **Severity:** medium: rare, but 18 of the game's escorts have no second line that orders the walk, so the quest could not be finished.
- **Fix:** where the friend stands no longer matters. If the quest of whoever ended the walk went on with it and the friend's did not, the
  friend's walk is kept and the NPC follows them. A friend who was credited is home, as before.
- **Proof:** `escortleftbehind1600.test.ts`, four tests more, with both orders of the script: the two with an idle friend failed first, the two
  with one at the keyboard were right already. Not played in the harness.
- **Ships with:** the server (peer image). No engine rebake. OT3-2952.
