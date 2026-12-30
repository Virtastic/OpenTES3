# 2822: single player, "Download all" gave a zip that no import took

- **Where:** `play/launcher.html` (the saves window), `play/import-save.html`, `play/spsaves.js` (`savesIn`), `play/spmods.js` (`zipEntries`).
- **What:** the front page hands out every save in one zip, the way to another computer or browser. "Import a save" and `/import-save`
  took single `.omwsave` files only and called the zip "not an OpenMW save (no TES3 header)". The player had to unpack it and pick the
  files folder by folder; two heroes' files of the same name could not be picked together.
- **Who:** whoever changes the computer or clears the browser after saving everything. **Severity:** medium.
- **Fix (OT3-3788, page):** both pages take the zip as well, picked or dropped, also one packed by Windows or macOS. Every folder of it
  stays a hero of its own (2821), two heroes of one name in one folder come apart, the times are kept (2825), what is here already is only counted, each file is checked against the
  zip's checksum. Read in the page with the mod manager's zip reader; nothing is sent anywhere.
- **Left:** zips over 4 GB (ZIP64) and encrypted ones are refused with the reason.
- **Proof:** `server/test/importzip2822.test.ts`, `importfolder2821.test.ts` ("2822"). **Not run yet, not played.**
