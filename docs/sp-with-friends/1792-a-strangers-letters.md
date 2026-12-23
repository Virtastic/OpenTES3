# 1792: one stranger could fill somebody's mailbox, and nobody else's letter arrived

- **Where:** `server/src/core/mail.ts` (`sendMail`), `server/src/persist/mailstore.ts`.
- **What:** a mailbox holds 50 letters and a character sends up to 20 an hour, all of them to one person if they like. After three
  hours the box is full. Friends who write are told so, until its owner has thrown the letters away one by one. A block stops
  new letters, not those that lie there.
- **Who is affected:** anybody a spiteful player knows by name, also while they are offline. **Severity:** medium.
- **Reproduce:** write 50 letters to one character in three hours, then write to them as a friend.
- **Fix:** five letters from one stranger lie in a mailbox at a time, all characters of their account together. One thrown away,
  answered with a return or expired makes room for the next. Friends, the party and the fellowship are not counted.
- **Proof:** `server/test/mail.test.ts` "finding 1792" (failed before the fix). Not played.
- **Needs:** server rebuild only. The live server has the fault. OT3-2936.
