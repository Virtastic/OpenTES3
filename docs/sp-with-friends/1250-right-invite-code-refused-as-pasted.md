# 1250: the right invite code was refused when it was pasted as Discord gives it

- **Where:** `server/src/auth/invite.ts` (`checkInvite`), `server/web/play.js`.
- **What:** a typed code was read without case, spaces, dashes and look-alikes, and with nothing else. The code with
  the signs Discord's "Copy Text" puts round it (```` ```CODE``` ````, `**CODE**`), with "Code: " before it, with the
  long dashes a phone makes, or as the whole invite link was "no working invite code", with the right code in it. The
  page then emptied the field and used the same words as for no code at all, so nobody could tell what was wrong.
  The link to our own Discord, which the page offers under "Need an invite code?", was typed as the code too.
- **Live (12 days, counted without identities):** 28 refusals for a wrong code from 14 visitors; 11 of them never got
  in. Six typed something of 20 characters (15 of the 28); a code is 14, and 14 with three signs on each side is 20.
  The log keeps only the length, so what they typed is not known.
- **Who:** new players on an invite-only server. **Severity:** high (each one stays outside).
- **Fix (OT3-2325):** a generated code is letters and digits only, so every other sign is dropped, a label before ":"
  or "=" is skipped, and an invite link gives its code. One reading per try: a try is still one guess, and a code
  written into the config by hand with signs of its own is compared as before. The page says which of the two it was,
  shows the refused code and the shape of a real one, and names our Discord link for what it is before a try is spent.
  The log line now also counts the letters and digits of a wrong code (never the code).
- **Proof:** `invite.test.ts` (11 pasted forms accepted, 9 near misses refused), `signindoor.test.ts`; seen in Chromium
  against a local server with a stand-in provider, before and after. Server rebuild only.
