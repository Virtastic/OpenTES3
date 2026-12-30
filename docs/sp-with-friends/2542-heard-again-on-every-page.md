# 2542: what is only heard or read was heard again on every new page

- **Where:** `server/tools/scan-quests.mjs` (`actsFromZero` with `heard`), `server/src/core/content-table.ts` (`memberRestoreOf`).
- **What the player sees:** Solstheim's six standing stones ring once more in every session, long after their ritual. Somebody beside whom the page is loaded says a line again, a message comes up again.
- **Root cause:** a page that has just loaded holds 0 in every variable of every object, until the state of the cell comes. [1390](1390-scripts-start-from-nothing-at-login.md) sends the memory of a script
  with the login if it would do a lasting thing again from zero. A sound, a voice or a message was not counted as one.
- **Who:** everybody, alone too. **Severity:** low.
- **Fix:** the same walk through the script, asked for sounds, voices, messages and films, gives a second mark, `heardFromZero`. The memory of these scripts goes out with the login too. The mark does nothing else: such
  a script is not added to those kept with script classes off (1391).
- **The other way, not taken:** let the page hold a cell's scripts until its state is there, as the simulator does (1412). It would make every quest script wait at every door for the server's answer. With 1390, 2280,
  [2541](2541-the-room-was-left-out-at-a-reload.md) and this one, what a marked script remembers is on the page before it can run, so nothing is left for it to wait for.
- **Not covered:** a script on an item in the pack; what the scanner cannot tell from the text.
- **Proof:** `server/test/heard2542.test.ts` (the rule; the login; the retail files: the six stones, and no row that had the first mark gets the second). Not played.
- **Needs:** peer image (tables, server). Plane OT3-2726.
