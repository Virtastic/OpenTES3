# 1081: a save store the browser could not open or read at the start was deleted by the page's next flush

- **Where:** `play/index.html` (`__mountUserStore`, `__omwSyncfs`), `play/spsaves.js` (the list of saves, the move of
  older saves).
- **What:** the page reads the player's files from IndexedDB into memory at the start and later writes memory back. The
  write deletes from IndexedDB every file memory does not have. It ran right after the read, whatever the read had said:
  1. the store did not open at that moment: every save was deleted, for good.
  2. one save could not be read: all were deleted at the first write; the readable ones were written back by a later one,
     the unreadable one was gone for good. Closing the tab in between lost all of them.
  3. the tab was hidden or closed, or 15 seconds passed, while the read still ran: the same, all deleted and then written
     back.
  On the front page one unreadable save also made the list say "No saves yet.", and stopped the move of the saves of an
  older version at every start.
- **How to reproduce:** `IDBFactory.open` fails once for the save store (Chrome: "Internal error opening backing store"),
  or `get` fails for one save ("Failed to read large IndexedDB value").
- **Who:** single players whose browser has such a fault: a full or failing disk, a profile copied or restored, a crash
  while writing. Online only the settings are kept there. The live log of nine days holds no such line, so it is rare.
- **Severity:** high: it takes everything, and nothing was said.
- **Root cause:** emscripten's IDBFS makes the store equal to memory and cannot know that memory is incomplete.
- **Fix (OT3-2160, page only):** `__loadUserStore` leaves an unreadable file out and brings in the others, asks a store
  that does not open twice more, and hides from every later write what it did not get to read, so it is never deleted (a
  file the game writes under the same name still replaces it). No write starts while the read runs. The player is told
  once, in the page's existing single-player note: "One of your saves could not be read from this browser’s storage.
  Nothing was deleted. Reload the page to try again." The front page lists every save it can read, and an older save that
  could not be read stays where it is and is tried again at the next start.
- **Left:** if the store never opens during a start, the game runs with the default settings, and those replace the
  player's settings when the store opens again. Saves are not affected.
- **Proof:** `server/test/spstoreguard.test.ts` (the page's code over a copy of IDBFS's rules) and
  `server/test/spunreadablesave.test.ts`, failed first. In headless Chromium 159 with three saves of 3 MB, the live engine
  files (541aa95e601e) and the fault injected:

  | fault | page before: deletes, saves left | page now: deletes, saves left |
  |---|---|---|
  | the store does not open once | 3, none | 0, 3 |
  | one save unreadable | 3, 2 | 0, 3, and the note was shown |
  | a write while the read runs | 3, 3 (written back later) | 0, 3 |

**Game proof:** s2146 (not run by the harness yet). Its steps ran on 2026-12-22 in headless Chromium with the free demo and the engine of e737b7183: the store that
did not open once, and one save that could not be read, cost no save, and the player was told about the one.
