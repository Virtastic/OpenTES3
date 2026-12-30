# 2825: single player, imported saves all bore the hour of the import

- **Where:** `play/spsaves.js` (`fileEntry`, `writeImport`), "Import a save" on the front page, `/import-save`.
- **What:** every imported save was stamped with the present. The game goes by the time of the file: F9 at the title loads the newest save
  of all, the list has the newest on top, and the oldest quick save is the one written over. After ten saves in one go the newest was
  whichever the browser handed over last.
- **How to reproduce:** import three saves of different days at once, press F9 at the title.
- **Who:** whoever brings more than one save. **Severity:** low: nothing is lost, but an old game loads and it looks as if progress was gone.
- **Fix (OT3-3791, page):** the file's own time is kept, never one in the future. Our zip carries the times too (2822).
- **Left:** a save fetched with "Download" has the hour of the download as its file time; the save itself does not say when it was made.
- **Proof:** `server/test/importfolder2821.test.ts` ("2825"). **Not run yet, not played.**
