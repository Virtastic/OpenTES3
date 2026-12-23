# 2049: the first character could not be made, and Play stayed grey

- **Where:** `play/launcher.html`, the characters' page of an account that has none yet.
- **What:** the page makes the first character by itself. When the server could not (restarting, too many asks, no answer) it said
  "Could not create the character", with nothing selected and Play grey. The way on was to click the row "New character", which
  nothing said.
- **How to reproduce:** a new account; the server answers 500, or not at all, to the first character.
- **Who:** newcomers, while the server restarts or is under load. **Severity:** medium.
- **Fix (OT3-3120):** the row is selected before the page makes the character, so the button reads "Create character" and makes it
  at the next press. Pressed meanwhile it does nothing: still one character.
- **Proof:** `wayin1711.test.ts` (three kinds of failure, and one character only); seen in Chromium.
- **Ships with:** the page (engine image). The live build 8093645c has the fault.
