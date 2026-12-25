# 1798: two friends who invited each other were told to leave the party they are in together

- **Where:** `server/src/core/social.ts` (`partyAccept`).
- **What:** two friends invite each other and both press Join at the same moment. The first press makes the party. The second was
  answered "Leave your current party first.", and that party is the one with this friend.
- **Reproduce:** both invite, both press Join before the other's answer is on the screen.
- **Who is affected:** friends forming a party. **Severity:** low.
- **Fix:** an invitation from somebody already in your party is accepted and used up ("You joined the party."). Somebody else's is
  still refused while you are in a party.
- **Proof:** `server/test/crossinvite1798.test.ts`, on the real server; it fails on the old code. Not played.
- **Needs:** server rebuild. OT3-3030.
