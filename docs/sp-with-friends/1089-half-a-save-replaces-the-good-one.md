# 1089: a save that stops half way took the place of the last good one

- **Where:** `openmw/apps/openmw/mwstate/statemanagerimp.cpp` (`StateManager::saveGame`).
- **What:** quicksave, autosave and "overwrite" all write into the file of the older save. The engine opened that file,
  which empties it, and then wrote. When the browser refuses the memory for the file half way (a long session on a machine
  short of memory, the very moment a save matters most), the engine stops there, and the page stores what is in the
  files: the first part of the new save. The old one was gone. The menu then shows no such save, or one that does not load.
- **How to reproduce:** in headless Chromium, with the engine of 2e333f582: quicksave (90,249 bytes stored), make the
  browser refuse the file's memory above 30,000 bytes, quicksave again: 28,673 bytes stored, the engine stopped.
- **Who:** single players, any data. Not known how often: a save cut short looks like a missing one.
- **Severity:** high (the last save lost), rare.
- **Root cause:** the desktop code of OpenMW writes over the old file too. On the desktop a stop in that moment is very
  rare; in the browser the memory of a page has a limit. The C++ stream also reports no error when only a part could be
  written, so such a save counted as "saved".
- **Fix (OT3-2330, engine):** the new save is written beside the old one (`<name>.omwsave.partial`), its size is compared
  with what should be there, and only then does it take the old one's name. A half that a stopped engine leaves is not
  listed anywhere, and the next start removes it. A save refused without a stop says "Failed to save game" as before, with
  the old save still there.
- **Proof:** `server/test/spsavewhole.test.ts` compiles the engine's own lines and runs them with a limit on the file size
  (failed first: "saved", with a cut file). In Chromium the page's store takes the partial file and the rename as it
  should: one save stored, whole. The new engine code itself waits for the rebake.
- **Cost:** while a save is written over another, both are in memory.

**Game proof:** s2146 (not run by the harness yet). In headless Chromium, with an engine from before the fix (e737b7183, 2026-12-22), it fails as it
should: 28 KB took the place of the quicksave of 90 KB, and F9 did not load it.
With the engine of fa9f11571, which has the fix, it passes there: the first quicksave is still stored and F9 loads it.
