# 2113: the right invite code was called wrong after "Make a second account"

- **Where:** `server/web/play.js`, `carry` and the refusal `other_provider`.
- **What:** somebody who has an account with Google presses Discord. The page says so and offers "Make a second account with Discord instead".
  That link was drawn once, with the code known at that moment; a code typed afterwards went onto the two buttons only. The sign-in left without a code, and
  the next page read: "This server is invite-only, and <the right code> is not its invite code", with the field empty again.
- **How to reproduce:** sign in with the other provider, same e-mail address, no code; type the right code; press the link.
- **Who:** a returning player who wants a second account on an invite-only server. **Severity:** medium: they are told that a good invite is bad.
  Not on the live build 8093645c, which has no such link.
- **Fix (OT3-3232, server page):** the link takes the typed code as the buttons do.
- **Proof:** `server/test/signindoor.test.ts` 2113 (red without the mend). Found and followed on the wire in a real Chromium against the real front door, with a
  stand-in for the two providers.
