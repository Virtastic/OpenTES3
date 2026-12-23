# 1929: a party that stopped in the middle of an escort did not have one walk any more when it came back

- **Where:** `server/src/phase/escort.ts` (`resumeWaits`, `sameWalk`, `take`, `releaseGuests`).
- **What:** two of a party walk one quest NPC, everybody leaves (the evening is over, or the server restarts), and they come back one after the other.
  The walk begins again for whoever is first. The second was not taken into it:
  - the leader first: the friend's own NPC was kept "with them, out of sight" (finding 747). Both saw the leader's walk to its goal, and the quest ended for both.
    The friend's record still said that the NPC follows them, so later, alone somewhere, it stood beside them again.
  - the friend first: the simulator got a second copy for the leader, and each NPC followed one of them;
  - a friend with the quest first, the leader only came along: the NPC did not walk on the leader's screen.
- **How to reproduce:** the steps above; `server/test/escortback1929.test.ts`.
- **Who:** every party that stops in the middle of an escort, with this build and with a record of the live build (finding 1928). **Severity:** medium.
- **Root cause:** a walk is known by an id that is new at each start. Finding 741 takes a friend back into a walk that is still running, by that id.
  After everybody had left there was none left to compare.
- **Fix (OT3-3140):** the wait and the guest mark keep the id of the start the quest ordered (`walk`). It stays the same however often the walk begins again.
  Somebody who comes back while a friend of their party walks it is in it again, wherever the NPC is by now, as after a dropped connection.
  Who has left the party begins their own, as before.
- **Limits:** a wait written before this fix by this build (nobody has one outside of tests) has no `walk` and comes back as before. A record of the live build has one, from its old id.
- **Rollback:** the live build reads neither the waits nor the marks. `walk` is in `test/upgradefixture.ts`.
- **Proof:** `server/test/escortback1929.test.ts`, seven tests on a real server: where they set out and on the road, either one first, to the end of the quest; with a leader who
  only came along; and no longer in one party. Three of the four orders failed before; one of the two with a guest fails without its part of the change. Not played. Server rebuild only.
