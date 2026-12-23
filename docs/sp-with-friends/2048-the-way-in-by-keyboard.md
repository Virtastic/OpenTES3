# 2048: the way in by keyboard and by ear

- **Where:** `play/launcher.html` (front page, characters), `server/web/play.js` (sign-in page).
- **What:** (0) every character was a stop for Tab and a stop selects, so on the way to Play the choice always ended on "New
  character": the button read "Create character" and made one; (a) Tab walked out of an open box (a message, Delete, the username, the saves) into the page behind it; (b) the
  characters' page began with the keyboard nowhere, though a character was selected; (c) after "Cancel" in the Delete box the
  keyboard was nowhere again; (d) "Import a save" could not be reached with Tab; (e) what the sign-in page says (a refused invite
  code, "Your session has ended") and what became of Delete was not read out by a screen reader; a character's row was read as
  its first letter, its name and "Delete ..." in one; (f) with five or more characters Play lay below a window of 633 px
  (a 1366x768 laptop), and at 200 % the name over the page took two thirds of it.
- **Who:** players without a mouse in hand, or with a screen reader. **Severity:** medium for (0): a character nobody asked for, of eight an
  account may have; the rest low.
- **Fix (OT3-3119):** Tab stops at the selected character alone, the arrows go from one to the next; Tab goes round in the open box; the selected row has the keyboard, so Enter plays; "no" goes back to where
  the player was; the file field is there for the keyboard; messages are live, refusals at once; a row reads "name, level 7,
  played ...". The list is as high as leaves Play on the screen, and a window lower than 480 px does without the name.
- **Proof:** `doorkeys2048.test.ts`, `wayin1711.test.ts`; walked with the keyboard and the names read out of Chromium's own accessibility tree.
- **Ships with:** the page (engine image), and the sign-in page (server image). The live build 8093645c has the fault.
