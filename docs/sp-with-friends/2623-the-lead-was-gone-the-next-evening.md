# 2623: the leader logged off first, the friend a minute later, and the next evening the lead was the friend's

- **Where:** `server/src/core/social.ts` (`sweepAwayLeads`).
- **Seen:** not in a run; found by reading what a party keeps while its members are away (OT3-3541).
- **What:** a leader who is away for two minutes hands the lead to a friend who is here. The time began when the leader left, and it was only taken back when a member was in the world to see the leader again. When the friend stopped as well, before the two minutes were over, it ran on all night. The next evening the friend was on first, by some seconds, and had the lead at the first pass (within two seconds): the party's world became the friend's, for good. The one who used to lead then stands in a world where people their own quests need may be dead or gone ([1565](1565-the-first-to-log-off-comes-back-behind.md)).
- **The same with Sync Up:** the one the party is lined up on logs off, then the others: the party was no longer lined up on them.
- **How to reproduce:** a party of two; the leader closes the page, the friend closes theirs a minute later; after any time longer than two minutes the friend logs in first and the leader ten seconds after. The server must not have been restarted in between (a restart forgets the time, finding [1563](1563-the-lead-went-to-whoever-loaded-first.md)).
- **Who:** friends who stop together, the leader first. **Severity:** medium: no item and no step is lost, and the friend can hand the lead back, but nothing tells them that they should.
- **Live and Christmas:** both have it (read).
- **Fix:** when nobody of a party was here for two minutes, the time is forgotten, and the two minutes begin when the first of them is back. While one friend stays, everything is as before. A friend who plays on alone and reloads the page, once or again and again, does not hold up the lead: a shorter time away counts as here.
- **Not covered:** a leader who logs off while the friend plays on for more than two minutes. That is 1565, the maintainer's decision (OT3-3242).
- **Proof:** `server/test/party.test.ts`, the four cases "finding 2623". Not run, not played. Server image only.
