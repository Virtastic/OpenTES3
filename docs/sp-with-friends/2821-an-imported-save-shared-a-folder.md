# 2821: single player, an imported save shared the folder of a hero of the same name, and F5 wrote over the other's quick save

- **Where:** `play/spsaves.js` (`importTarget`, `writeImport`), used by "Import a save" on the front page and by `/import-save`.
- **What:** an import went into the folder of the hero's name. The game takes one folder for one hero and keeps one quick save and one
  autosave in it (`max quicksaves = 1`), writing over the oldest (`QuickSaveManager`). With a hero of that name in the browser already,
  two quick saves lay in one folder: the next F5 wrote over one of them without a word, the F5 after that over the other. Resting did
  the same with the autosave. Two heroes of one name also stood in the game's list as one.
- **How to reproduce:** a hero "Zack" with a quick save; import the quick save of another "Zack"; load it, press F5 twice.
- **Who:** whoever imports a save and has a hero of that name, or imports a newer quick save of the same hero. Saves with names of their
  own are never written over. **Severity:** high for those people: progress lost for good. By reading, no report from a player.
- **Fix (OT3-3781, page):** an import goes into a folder nobody uses: "Zack", then "Zack (2)". Files of one hero that are imported on one
  visit of the page still come together: same name, race, class, face, hair and sex in the save's own record of the player, a file name
  that is free, no second quick save or autosave, and nothing in the folder that the page did not put there itself. The same file twice
  is "here already", whatever its name. An import is one transaction, so a full storage leaves the other saves as they were, and the
  page says that there is no room.
- **What the game shows:** two entries of the same name in its list of heroes, each with the level and the class of its highest save, as
  the desktop game does with two heroes of one name. Each entry lists its own saves with their pictures. F5, resting and "Save" go into
  the folder of the save that was loaded (`StateManager::loadGame`, `setCurrentCharacter`).
- **"Download all" and back:** the zip has a folder for each hero's folder. Unpacked and imported folder by folder they stay apart; two
  quick saves are never put together, not even out of one pile. Since 2822 the zip can be imported as it is.
- **Left as it is:** saves that were mixed in one folder before. Which hero they belong to cannot be told for certain, and nothing more is
  lost as long as the saves have names of their own. Two heroes alike in all of the above, with no quick save among the second one's
  files and no file name in common, imported on one visit, still come into one folder. So does an import into a folder of this visit that somebody emptied and refilled
  from another page with a file of the same name.
- **Proof:** `server/test/importfolder2821.test.ts` (six tests, the game's rule for F5 among them) and `spsaves.test.ts`. **Not run yet,
  not played.** A real save has not been read with it: there is none on this machine.
