# 1711: "sign_in_first", and a way round the username

- **Where:** `play/launcher.html` (the username screen and the character screen at `/join`).
- **What:**
  1. A tab left on the character screen until the sign-in had run out (24 hours without use): Play answered "Could not
     open the world: sign_in_first. The multiplayer server may be unreachable, please try again in a moment." Trying
     again gave the same. Delete a character, Delete my account and the username screen showed the bare word
     "sign_in_first"; Download my data only "Could not download your data". The username screen had no way on at all.
  2. A new player who reloaded the username screen came to the front page, and from there "Morrowind Online" led
     straight to the characters: the username was never asked. Others then see "Outlander-" and six signs, and friends
     do not find them by a name of their own.
- **How to reproduce:** 1. sign in, leave the tab for a day, press Play. 2. On "Choose your username" press F5, then
  "Morrowind Online".
- **Who:** 1. everybody who keeps the tab open overnight, so also whoever has it open from before a release. 2. New players.
- **Severity:** high for 1 (no words that help; a way round exists: the front page, twice), medium for 2.
- **Root cause:** 583 had taught the list, "New character" and the boot ticket what a 401 means, but Play asks for the
  world before it asks for the ticket. The username was checked only where the sign-in comes back, not on the second
  way to the same screen.
- **Fix (OT3-2859):** every request of these screens takes a 401 to the sign-in page, which says "Your session has ended.
  Sign in again." One function asks for the username, on both ways in.
  Deleting a character that is in play said "Sign out there first", which the game has no button for: now "Leave the
  game there first, then try again" (this line is the server's).
- **Proof:** `wayin1711.test.ts` runs the page's own script (both tests failed before); both seen in Chromium with a
  stand-in server before the fix, and after it.
- **Ships with:** the page (engine image, no rebake of the engine). The live build 8093645c has both faults.
