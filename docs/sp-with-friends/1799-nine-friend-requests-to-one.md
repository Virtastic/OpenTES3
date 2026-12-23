# 1799: ten friends who add each other on their first evening: the last was refused three of nine requests

- **Where:** `server/src/core/social.ts` (`spamRefused`, `socialTuning.friendTargetCap`).
- **What:** one person could get six friend requests in ten minutes from people who are not friends yet. In a group of ten the one
  whom the other nine add got six; three of the nine read "Too many requests pending" and had to try again up to ten minutes later.
- **Reproduce:** nine new players send the tenth a friend request within ten minutes.
- **Who is affected:** groups of eight and more on their first evening. **Severity:** medium.
- **Fix:** ten for friend requests. Party and fellowship invitations keep six, and one person still sends at most ten in ten minutes.
- **Proof:** `server/test/friendrequests1799.test.ts`, on the real server; it fails on the old code. Not played.
- **Needs:** server rebuild. OT3-3031.
