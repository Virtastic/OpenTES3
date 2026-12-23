# 2070: a newcomer who came back before their first character was finished was thrown into the game again

- **Where:** the characters' page, `play/launcher.html`, `enterWorld` and `runCharacterSelect`.
- **What:** the server lists a character once its creation is finished; before that there is nothing on the list. The page, finding
  none, makes one by itself and starts the game. That is meant for the moment after the first sign-in, but it did so on every way
  back too: Exit during creation, "Back to your characters" on an error panel, "Morrowind Online" in a tab that is signed in. When
  the game could not start, this was a circle: error, Back, game, error. Signing out, or another account, could not be reached.
- **How to reproduce:** sign in with a new account, press Exit in the first room.
- **Who:** every newcomer who leaves, or whose game does not start, before creation is finished. **Severity:** high.
- **Fix (OT3-3155):** on a way back nothing starts by itself. "New character" is chosen and "Create character" is one press away.
  Straight after the sign-in, and after the upload of the game files, a newcomer still goes into the game without a press. F5 in
  the middle of creation still goes on with the same creation; F5 on the characters' page is a way back.
- **The half-made character:** it was never on the list or counted among the eight, and is not now; ten starts take no place. The
  answers already given are kept for a day and offered again (finding 1213). The page makes none on a way back until asked.
- **Proof:** `wayin1711.test.ts` runs the page's own script (sign-in, way back, signing out, F5, after the upload),
  `accountroutes-frontdoor.test.ts` the server's list and limit. Seen in Chromium with a stand-in server; no real game was run.
- **Ships with:** the page (engine image). The live build 8093645c has the fault (read: its page makes one whenever the list is empty).
