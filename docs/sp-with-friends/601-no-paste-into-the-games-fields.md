# 601: text copied outside the game cannot be pasted into the game's own fields

- **Where:** `play/index.html`, the clipboard bridge (`GAMEPASTE`).
- **What:** Ctrl+V in a character's, spell's, potion's or enchanted item's name, a save's name or a
  search box does nothing, or puts in an older text copied inside the game. On a Mac, Cmd+V, Cmd+C,
  Cmd+X and Cmd+A do nothing in these fields. The page's own fields (chat, Social) were fine.
- **Severity:** low.
- **Root cause:** the page takes the text from the browser's `paste` event, which follows the Ctrl+V
  keydown and never comes when that keydown was prevented. SDL's emscripten backend prevents every
  Ctrl+key. On a Mac the event does come (Cmd is not Ctrl), but MyGUI's edit box pastes on Control only.
- **Fix (OT3-1912, page only):** with a window open (no pointer lock) the page holds Ctrl+V back from
  SDL, puts the text in SDL's clipboard when the event brings it, then presses Ctrl+V in the game, so
  the first press pastes the right text. Cmd+V, C, X and A are pressed as Ctrl+key. In play, with the
  mouse captured, the keys are untouched (sneak is Ctrl).
- **Proof:** `server/test/gamepaste.test.ts` (4 tests, 2 fail on the old page). The browser's rule and
  the new block were run in Chromium 159 and Firefox 162 (Linux, headless): no paste event after a
  prevented keydown; with the block the game's V comes after the text. The Mac keys were only run in
  the test, not on a Mac.
