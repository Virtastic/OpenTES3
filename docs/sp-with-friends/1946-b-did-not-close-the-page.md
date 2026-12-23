# 1946: a controller could not close the page's windows

- **Where:** `play/index.html`; in the engine `controllermanager.cpp`, `gamepadToGuiControl`.
- **What:** the page read a controller only while the player was down. Its windows also come up unasked: the first steps after the
  character is made, the trade window when somebody's trade opens, "Disconnected". B, which closes every window of
  the game, ended only the hold the page has on the game (`exitCurrentGuiMode`): the character walked again, the window
  stayed over the screen, and only a mouse or a keyboard took it away.
- **How to reproduce:** make a character with a controller; press B at the first steps.
- **Who:** players with a controller. **Severity:** medium.
- **Fix (OT3-3038):** B closes the page's window on top, like Escape; a window still up below takes the hold again. A
  presses the button of a message box (the next step, the one with the ring, "Back to your characters"). A press held since
  before, or in the first second of "Disconnected", does nothing. Chat, the rows of Social and the handle still need a keyboard
  and mouse, as the note for controllers says.
- **Proof:** `pagewindows1940.test.ts`; pressed in Chromium with a made-up controller, without the game.
- **Ships with:** the page (engine image). The live build 8093645c has it.
