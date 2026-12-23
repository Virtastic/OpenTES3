# 1943: Enter on a button of Social opened the chat

- **Where:** `play/index.html`, `omwKeyRoute` and `askConfirm`.
- **What:** Enter means "chat" to the page, whatever has the focus: whoever went to "Accept" or "Mail" with Tab and pressed Enter got
  the chat over the window. Space went to the engine as well, which cancels every key it is given. In a confirmation the
  focus stood on Cancel, and Enter accepted: the ring said one thing and the key did the other.
- **How to reproduce:** O, Tab to a section, Enter. Or: Accept trade, then Enter while Cancel has the ring.
- **Who:** everybody who uses the window by keyboard. **Severity:** medium (a trade or a letter could be sent by "Cancel").
- **Fix (OT3-3001):** Enter and Space press the button that has the focus. A confirmation opens with the ring on what
  Enter does (Enter confirms, Escape cancels, as decided in OT3-929), and Enter on Cancel cancels. On the x, which has the
  focus when the window opens, Enter still opens the chat, as before.
- **Proof:** `pagewindows1940.test.ts`; pressed in Chromium with a stand-in for the engine's key listener: Enter sends the
  trade, Tab and Enter sends nothing.
- **Ships with:** the page (engine image). The live build 8093645c has it.
