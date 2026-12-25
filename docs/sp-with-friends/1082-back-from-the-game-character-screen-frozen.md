# 1082: Back from the game to the character screen: "Opening the world…" for ever, Play greyed out

- **Where:** `play/launcher.html` (the character screen at `/join`, `bootGame`).
- **What:** Play on the character screen shows "Opening the world…", greys the button out and goes to the game page. A
  player who then presses the browser's Back button gets the character screen exactly as it was left: the text, the grey
  button, and nothing that ever ends it. Only a reload by hand helped, and that led to the front page.
- **How to reproduce:** sign in, pick a character, press Play, press Back while the game loads.
- **Who:** anyone who uses Back before the game has started, in Chromium and in Firefox.
- **Severity:** medium.
- **Root cause:** the browser keeps the left page in memory (back/forward cache) and shows it again without running its
  scripts. The screen gives its answer once, and it had given it.
- **Fix (OT3-2161, page only):** a character screen that was left for the game and comes back this way starts again, the
  way "Exit" from the game arrives there: a fresh list and, at Play, a fresh ticket.
- **Proof:** `server/test/backtodoor.test.ts` (failed first). In headless Chromium 159 and Firefox 161, with the server's
  answers played by a small local one: before the fix the screen came back with "Opening the world…" and Play greyed out;
  now it comes back with the list and Play starts the game again.
