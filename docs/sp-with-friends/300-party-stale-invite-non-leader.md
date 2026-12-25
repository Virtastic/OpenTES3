# 300: a stale party invite from a non-leader admits the invitee into someone else's party

- **Where:** `server/src/core/social.ts` `partyAccept` (OT3-1746).
- **What:** only the leader may invite, but `partyAccept` checked only that the invite row existed.
  A (unpartied) invites B; before B answers, A accepts D's invite and joins D's party as a plain
  member (or A, leading, invites B and then passes the lead). B accepting A's invite put B into
  D's party: D never invited B, and a full stranger could slip into a party through any member.
- **Reproduce:** `server/test/partyedges300.test.ts` (the two finding 300 tests).
- **Who:** any party; severity medium (consent of the leader bypassed).
- **Fix:** an invite whose sender is now in a party they do not lead is void: `partyAccept`
  deletes it and answers `no_request`. Peer (tier2) rebuild; no engine rebake.
