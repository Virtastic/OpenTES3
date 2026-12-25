# 1942: the box that ends a session could not be used by keyboard

- **Where:** `play/index.html`: the keyboard guards ("Tab must stay in-game", "typing while the canvas lost focus"), the chat's
  key, `mpErrorModal`.
- **What:** the guards take Tab and give every other key to the game's canvas, and the chat takes every Enter. On a page whose
  game has ended that left no key for the box: Enter opened the chat behind it, Tab did nothing, Space moved the focus to the dead
  canvas. F5 was blocked too. The upload of the game files and the folder chooser before the start had the same. "Disconnected"
  also did not take the focus and did not tell a screen reader that it was there.
- **How to reproduce:** open the same character in a second tab; in the first one press Enter, Tab or Space.
- **Who:** everybody who plays without a mouse at hand or with a screen reader. **Severity:** medium.
- **Fix (OT3-3000):** while such a box is up its keys are the browser's: Tab goes round inside it, Enter and Space press.
  A key the player was still using in the game (the first second, or held down) does not answer it.
- **Proof:** `pagewindows1940.test.ts` and `failurescreen.test.ts`; pressed in Chromium with a stand-in for the engine's
  key listener, before (chat opened, focus on the canvas) and after (the button is pressed).
- **Ships with:** the page (engine image). The live build 8093645c has it.
