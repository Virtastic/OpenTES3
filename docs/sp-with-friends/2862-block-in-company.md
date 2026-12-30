# 2862: a block did not hold everywhere

- **Where:** `server/src/core/social.ts`, `pvp-consent.ts`, `server.ts`.
- **What:** waits for the mend to be live; the words are on the ticket (OT3-3807).
- **Severity:** medium.
- **Fix (OT3-3807):** a block now reaches the party's list, the leader's trips, and a duel or a trade that is open between the two.
- **After the second reader (OT3-3807, two commits):** the block is asked again at the yes to a trip or a "come to me", and it ends a trade that is
  held while the other's line is down.
- **After the second look (OT3-3807, one more commit):** whoever paid to follow a trip and was never taken there has the fare back, once, however
  that ends (see [1885](1885-paid-the-fare-and-stayed-behind.md)); and two people with a block between them are not asked along again after a
  reload or a late arrival. `partyfollowbusy.test.ts`, `trade.test.ts` (`OT3-3807`), red before.
- **Proof:** `amongpeople.test.ts`, green; the last two red before. Not played.
- **Ships with:** the server image alone.
