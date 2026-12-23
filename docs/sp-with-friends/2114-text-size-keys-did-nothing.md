# 2114: Ctrl with plus, minus and 0 did not change the text size while the game was open

- **Where:** `play/index.html`, the key guards (`TEXTSIZE`).
- **What:** the game has no control for the size of its texts. The browser's text size does it, and the game's windows follow
  (1517). But its keys, Ctrl (on a Mac Cmd) with plus, minus and 0, did nothing from the moment the engine was up, with a window
  open too. Only the zoom in the browser's own menu worked. The start page and the login were never affected.
- **Who:** everyone who finds the texts too small, online and in single player. **Severity:** medium.
- **Root cause:** SDL prevents the browser's action for every key with Ctrl, and for a key with Cmd while no text field is open.
- **Fix (OT3-3213, page only):** while the mouse is free (a window, the menu, chat, Social) these keys go to the browser and not to
  the game. In play, with the mouse captured, Ctrl stays the game's: by default Ctrl sneaks, minus and equals cycle spells and 0 is
  a quick key. Cmd is bound to nothing, so on a Mac these keys work in play too.
- **Not changed:** a player who has moved those actions to other keys still opens a window first. Ctrl with the mouse wheel is
  untouched.
- **Proof:** `server/test/textsize2114.test.ts`: the page's own guards with SDL behind them; every other key meets what it met
  before. Run with the real page and a stand-in for the engine that prevents keys as SDL does: Chromium 159 (key events: prevented
  before, left alone now) and Firefox 161 (headless, keys through the browser's own window: the page went to 109 %, 120 %, 109 %
  and 100 %; the old page, and the new one with the mouse captured, stayed at 100 %). Not tried with the real engine or on a Mac.
