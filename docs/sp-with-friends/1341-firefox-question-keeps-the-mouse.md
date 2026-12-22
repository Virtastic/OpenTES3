# 1341: in Firefox no click gave the mouse to the game while the browser's question about storing data was open

**Status:** fixed on the branch (pages only, no engine rebake), not deployed. The cause is measured in a real Firefox; the fixed pages have not
run there yet. OT3-2569.

- **Where:** the start of the game (`play/index.html`), the first save in single player (`play/spsaves.js` `askPersist`).
- **What a player saw:** the game runs, a click does not take the mouse, so nobody can look round. It lasts until the small question at the
  address bar is answered.
- **Who:** everybody in Firefox who has not answered it for good. **Severity:** high.
- **Live, 2026-12-09 to 12-22:** "The browser failed to lock the pointer" in 11 Firefox sessions of 11 people, seconds after the start. The log
  does not say whether the question was open; time and wording fit.

## Cause

The game asked for durable storage (`navigator.storage.persist()`) at every start. Chrome decides that silently. Firefox opens a question, and
refuses the mouse to every page while one of its popups is open (`dom/base/PointerLockManager.cpp`, `IsPopupOpened`).

Measured in Firefox 162 (Linux, no window): mouse granted before the question, refused on 3 of 3 clicks while it was open, granted again on the
next page, which closes the question. With the answer "no" kept, nothing is asked and the mouse is granted.

## Fix

- **In the game Firefox is not asked any more**, neither at the start nor at the first save.
- **The front page asks before single player starts,** as often as the game did: at every start until it is answered for good. It says where
  the question is and goes on with the answer, or after 20 s without one. The import and mods pages ask as before.
- **Saves are not easier to lose:** with "yes" they are kept as before; without it the player is still told once to export a copy.
- **The shared world does not ask in Firefox now.** Characters are on the server. What Firefox may clear when the disk is nearly full is the
  downloaded game files, which come again, and the settings.
- **Not covered:** a direct link to the game page skips the question. These are few. Live, 2026-12-01 to 12-22, page loads in Firefox that name
  no page they came from: at most 10, by at most 5 visitors, against 214 that came from our own pages, reloads included. (The other browsers,
  which do not ask: 146 against 1624.) So the game page does not ask later either. Whoever has answered on the front page once keeps the answer.

Chrome, Edge and Safari: unchanged.

Test: `durableask.test.ts`.
