# 1712: "Back to sign-in" never came to the sign-in

- **Where:** `play/launcher.html` (the character screen), `server/web/play.js`, `server/web/play.html`.
- **What:** the button "‹ Back to sign-in" on the character screen went to the front page. "Morrowind Online" there knows the
  tab is signed in and leads back to the same characters. Whoever had come in with the wrong account (the other
  provider, a family member's account) had no way to the sign-in but typing the address or opening a new tab. The
  username screen had no button back at all.
- **How to reproduce:** sign in, press "‹ Back to sign-in", then "Morrowind Online".
- **Who:** players with more than one account, and computers that are shared. **Severity:** medium.
- **Root cause:** "/" was the sign-in page when the button was made; since the chooser it is not.
- **Fix (OT3-2860):** the button goes to the sign-in page, and the sign-in started from there asks the provider for
  its choice of account (as after a refusal, finding 1256): Discord would otherwise go straight through with the same
  one. The username screen has the same button. The sign-in page has a small link to the front page, which it never had.
- **Proof:** `wayin1711.test.ts`, `signindoor.test.ts`; the round seen in Chromium with a stand-in server before the fix.
  What Google and Discord themselves show was not tried.
- **Ships with:** the page (engine image) and the server image, in either order. The live build 8093645c has the fault.
