# 1085: single player with your own Data Files: a folder one step off was "not found there"

- **Where:** `play/index.html` (`mountLocalMorrowind`, the panel "Use your Morrowind files").
- **What:**
  1. the panel took the Data Files folder or the folder right around it. A folder further up (a Steam library, a games
     folder) was answered with "Morrowind.esm and Morrowind.bsa were not found there".
  2. Windows keeps browsers out of Program Files, where Steam puts the game. Chrome shows its own "system files" box, and
     after that the panel said nothing. The ownership check of the online game has a text for this; this panel did not.
  3. A second press while the picker was open, or a folder that had been moved, showed the browser's own error text.
- **How to reproduce:** choose the folder above the install; or, on Windows, a game under Program Files.
- **Who:** single players who bring their own game. Live, in 400 hours: 8 sessions of 6 visitors met an error in this
  panel (6 "not found there", 1 "File picker already active", 1 folder that could not be read), and none of those
  sessions reached the game. Sessions without an error leave no line, so the share is not known, nor is which folder was
  chosen.
- **Severity:** high for those it hits: they do not get in.
- **Fix (OT3-2258, page only):** the panel looks for the folder that holds Morrowind.esm up to three folders down, reading
  folder names only, in Chromium and in Firefox. On Windows the texts for "not found", for a refused folder and for a
  closed picker say to copy Data Files to Documents and choose the copy. A second press says nothing, and a folder that is
  gone is named as such.
- **Proof:** `server/test/spownfiles.test.ts` runs the page's function with both kinds of picker (failed first). In
  headless Chromium 159 with real directory handles: a folder two above the game was accepted, one without the game got the
  text. Not run: Windows itself, a full start with retail files, and Firefox's folder input in a browser.

**Game proof:** s2148 (not run by the harness yet). Its steps ran on 2026-12-22 in headless Chromium: a folder three above Data Files started the
retail game in Seyda Neen, one without the game got the text. Windows and Firefox's folder input stay unseen.
