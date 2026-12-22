# 586: a day after the last "Play", the game files stopped

- **Where:** `play/index.html`: the server's game files (`mwdata-manifest.json`, `mwdata-mods.json` and every file read).
- **What:** the files are read with a cookie that the browser drops 24 hours after it was last set. The sign-in and the
  Play button set it (through `/locker/needed`); a reload, a rejoin and a change of world do not. After that every read
  is "not found": in play, voices go silent and objects are missing; after a reload the screen said "This server does
  not host a copy of Morrowind. Ask the operator to install the game data", which is wrong.
- **Not the same as OT3-1485:** that made the sign-in on the server renew itself while it is used. The browser's cookie
  still had its fixed day. The two tabs of 2026-12-03 fit this as well.
- **Who:** a tab kept going for more than a day. The longest page session in twelve days of live log is 4.7 hours, so it
  is rare today. **Severity:** medium.
- **Fix (OT3-1992):** the page renews the cookie from the sign-in it already holds, every six hours and once when a file
  list is refused, and carries on. If the sign-in has really ended the screen says so and its button goes to the
  sign-in page.
- **Proof:** `filesrenew.test.ts` (5 tests, 3 failing before) runs the page's own code against a stub server. Page only.
  Not seen in a browser.
