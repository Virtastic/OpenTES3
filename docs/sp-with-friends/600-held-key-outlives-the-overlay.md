# 600: a key or button let go in chat (or another window) stays held in the game

- **Where:** `play/index.html`, the overlay's keyboard and mouse shields (`HELDINPUT`).
- **What:** hold W, press Enter, type, let go of W while typing, close the chat: the character walks
  on by itself until W is pressed again. The same for the attack button let go over Social (opened
  with O while the weapon is drawn back), and for a button let go in another window after Alt+Tab:
  the blow stays drawn back, and the next click does nothing.
- **Who:** everybody who chats on the move, in every browser.
- **Severity:** high: a character walks off a cliff or into a fight while the player reads chat.
- **Root cause:** SDL's emscripten backend learns that a key is up only from the DOM `keyup`. The page
  kept `keyup` from it while one of its own fields had the focus, together with the press and the text.
  The mouse shield did the same with `mouseup`. On `blur` SDL resets its keyboard, not its buttons.
- **Fix (OT3-1909, page only):** a release always reaches SDL, which ignores one for a key it does not
  hold, so typed keys still never reach the game. A `mouseup` passes when the press was on the canvas.
  On `blur` the page lets go of the buttons still held.
- **Proof:** `server/test/heldinputoverlay.test.ts` runs the page's own block (3 tests, all fail on the
  old shield). The keyboard case was also run in Chromium 159 with the old and the new block: the old
  one leaves `KeyW` held, the new one nothing, and the typed letter lands in the field either way.
  Scenario s1851 (unrun) does it in the game.
