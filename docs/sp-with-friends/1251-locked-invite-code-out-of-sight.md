# 1251: a player locked out of the invite code could neither see nor change it

- **Where:** `server/web/play.js`, `server/src/auth/routes.ts`.
- **What:** after five codes from one address the sixth is not compared. The page said "Too many attempts with a wrong
  invite code. Wait a while before trying again.", hid the field, and left the last code on every link. So a player
  with a typing mistake could not mend it, spent the next try on the same wrong code twelve minutes later, and was not
  told how long to wait. The words were untrue for somebody whose neighbour on the same connection had done the
  guessing. After a cancelled sign-in, or an e-mail that is not verified, the field was gone as well.
- **Live (12 days):** 7 locked tries from 2 visitors; one of them got in later.
- **Who:** new players on an invite-only server. **Severity:** medium.
- **Fix (OT3-2325):** the field is there after every refusal with the code in it; a lock says that the code was not
  checked, in how many minutes to try again, and that returning players sign in as usual (they always could). The
  limits themselves are unchanged.
- **Proof:** `signindoor.test.ts`, `invite.test.ts`; seen in Chromium. Server rebuild only.
