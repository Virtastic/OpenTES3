# 2920: the browser closed its store during a flush, and the page stored nothing more until it was loaded again

**Status:** mended for the release of 1 January 2027, tests green, not played. OT3-3834. Page only, no new engine.

- **Where:** `play/index.html`, the flush of the player's files to the browser's own store (IndexedDB).
- **Seen live once:** 2026-12-26, 13:34:48 UTC, Chrome on Windows, just after a lost graphics device: "Uncaught InvalidStateError: Failed to
  execute 'transaction' on 'IDBDatabase': The database connection is closing", from Emscripten's `reconcile`.
- **Who:** whoever's browser closes the store while the game runs (little storage left, a graphics or browser process that starts anew).
- **Severity:** high for single player, where the saves go this way: every save after it was in memory only and lost with the page. Low online: the
  server keeps the character; only settings and key bindings go through this store.

## Cause

The page has an answer to a closing store since October: drop the dead connection, open it again, flush once more. It waits for the error in the
flush's callback. `db.transaction()` does not call back, it throws, and Emscripten's `reconcile` does not catch it (its `getRemoteSet` does). So the
callback never came, `__omwSyncing` stayed true, and each later flush only noted that it would like to run. Nothing told the player.

## Mend

The page's own wrapper round `reconcile` (findings 1081 and 1087) turns the throw into an answer. The old path then opens the store again. Both ways
into it are covered: the one write of a normal flush, and the writes in parts after a full store.

Two open ends beside it, found by the reader: the dead connection was dropped only the first time, so a second one that closed before a flush had
succeeded stayed cached and every later flush failed on it; it is dropped each time now, and only the retry is limited to one. And a flush that
threw before it began left `__omwSyncing` true; it is reset.

## Proof

`spstorefull.test.ts`, two cases over the page's own code: the store closes at the first write, and at a write in parts. Red before (the error came
through uncaught), green after; the flushes after it work too.
Two more for the open ends: the store closes twice in a row, and a flush that cannot begin. Red before, green after.

Not covered: a store the browser refuses to open again. The player is told of that as before.
