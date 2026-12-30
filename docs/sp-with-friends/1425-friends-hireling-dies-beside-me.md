# 1425: a friend's hireling died beside me and its body did not answer

- **Where:** server `src/phase/escort.ts` (`walkersOf`, `releaseGuests`), `src/phase/followerpack.ts` (`bury`, `leave`), `src/server.ts`
  (`onVariantDeath`).
- **What:** two rules met. By finding [743](743-companion-body-cannot-be-searched.md) a friend who walked along finds the dead NPC's own gear
  on it. By finding [750](750-friends-slave-gone-from-my-world.md) whoever did not tell an NPC to follow is only a guest when no quest names
  it, and a guest found nothing (496). So the friend's search of a hired companion's or a slave's body got no answer: the window stayed empty.
- **Reproduce:** two in a party; one hires somebody, who dies; the other opens the body.
- **Who:** parties with a companion or a slave. Never live: 750 is not on the live build. **Severity:** medium.
- **Fix:** 496 keeps a quest's NPC from a friend who has not got that quest. Where no quest names the NPC there is nothing to keep. The guests
  who stood by at the death find its own gear, one copy each, without what its owner gave it or took out. No quest item is paid to them. While
  they stay there it is dead for them; once they leave it is alive at its place for them, to be hired (750), and the old body is off their
  record. Left on record, it would have been there again when they lost their own.
- **As before:** an NPC a quest names gives a friend without that quest no answer (496, and 743's own test). By reading, their
  page opens the window at once with its own copy of the gear, and each thing they take goes back with
  "That is not here in the story you are in."
- **Mended in January (OT3-2641):** the server now says that the body is not theirs to search (`ContainerNotYours`), and the window shows nothing on
  it. That is a mark on the body, which ends with this death. No empty list is sent: it would undress the body, and the NPC once it lives for them again.
  The first time, the gear can still be seen for about a third of a second, until the answer is there. By reading; not run yet, not played. Engine bake and peer image.
  - The right to a body can be written a moment after it was opened (a kill credited late, a quest that gets that far). Its things then come unasked, if they were refused it in the last minute, are
    still near and have opened nothing else since; before, the window stayed empty until the next opening. Test: the last of `hirelingbody1425.test.ts`; not run yet.
  - A page from before this change does nothing with the new word (the engine hands `MP_ContainerNotYours` to a script that has no handler for it): it shows the gear as before.
- **Left:** friends who hire it one after the other, and lose it each time, all find its gear each time: 33 gold at most (KNOWN-LIMITS-V2).
  Read, not seen: whoever took its clothes may see it without them at its place until the page is loaded again.
- **Proof:** `hirelingbody1425.test.ts`, five tests on a real server: either of the two leads, nobody had looked into it before, the simulator's answer
  comes late, somebody has left by then, a quest item, a quest's NPC. Four fail without the fix, two without the clearing of the record.
  `companioncorpse743.test.ts` passes again, unchanged, with the tests of 645, 566, 708, 750 and 1142. Wired server tests, no engine. Server
  rebuild (peer image). OT3-2634.
