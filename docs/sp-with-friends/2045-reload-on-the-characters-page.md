# 2045: a reload of the characters' page threw the player out

- **Where:** `play/launcher.html`, the script that runs before the page is drawn (`/join`).
- **What:** the sign-in's ticket leaves the address the moment it is read. A reload of the characters' page or of "Choose your
  username", or Back from the game where the browser did not keep the page, came to `/join` without one and was sent to the front
  page, as if nobody had signed in. The sign-in was still there, in the tab.
- **How to reproduce:** sign in, press F5 on the characters' page.
- **Who:** everybody who reloads there, first of all somebody whose list did not load. **Severity:** medium.
- **Fix (OT3-3091):** with a sign-in in the tab the page goes on as Exit from the game does (`#characters`: a fresh list, the
  username if there is none yet, a fresh ticket). Without one it is the front page, as before.
- **Proof:** `backtodoor.test.ts`; seen in Chromium with a stand-in for the server.
- **Ships with:** the page (engine image). The live build 8093645c has the fault.
