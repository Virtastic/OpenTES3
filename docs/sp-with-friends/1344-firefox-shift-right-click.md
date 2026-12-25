# 1344: in Firefox Shift + right click with a free cursor opens the browser's own menu, and the mouse is refused until it is closed

**Status:** a limit of the browser, not fixed; the way round it is in `docs/FIREFOX.md`. OT3-2613.

- **What a player sees:** Shift is still down (running, or taking a whole stack) and a right click closes the inventory. Firefox's menu opens over
  the game, and the next click does not take the mouse.
- **Who:** everyone in Firefox. **Severity:** low, the menu is closed and the game goes on.

## Measured (Firefox 162, Linux, no window)

| | menu event reaches the page | the next click takes the mouse |
|---|---|---|
| right click, cursor free | yes, and the page stops the menu | not measured |
| Shift + right click, cursor free | **no** | **no**: "The browser failed to lock the pointer" |
| Shift + right click, mouse held by the game | no, and nothing opens | it is still held |

## Cause

Firefox shows its menu for Shift + right click without telling the page, on purpose, on every site (MDN, "contextmenu event"). It refuses the
mouse while any of its menus is open.

## Looked at beside it, no fault found

Same Firefox: Alt, F7, F10, Tab, Backspace, `/`, `'` and the mouse's side buttons do nothing of their own when the page stops them, as the game
does. A name with an apostrophe does not open the quick search, because SDL stops the character while text is typed (SDL 2.32.10,
`Emscripten_HandleKeyPress`). Not tried on Windows, where the menu opens on the release of the button.
