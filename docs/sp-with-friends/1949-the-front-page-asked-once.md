# 1949: "back in a moment", and it never came back

- **Where:** `play/launcher.html`, the Morrowind Online card of the front page.
- **What:** the server's state was asked for once, when the page opened. Restarting, recovering, down for maintenance, full or
  not reachable then stood on the card until the player reloaded the page by hand, also long after the server was back. "Full
  right now" did not say that a player can wait in line, which the game does by itself.
- **How to reproduce:** open the front page while the server restarts and wait.
- **Who:** everybody who comes while the server restarts or is full: Christmas night. **Severity:** medium.
- **Fix (OT3-3090):** while the card says anything but open, the page asks again every 15 to 25 s (each page
  its own beat, so 200 that opened together do not ask together: about 10 small answers a second), and at once when the player comes
  back to its tab; a tab nobody looks at does not ask. An open server is not asked again. "Full right now. You can wait in line."
- **Proof:** `chooserstart.test.ts` (six states, each back to open by itself); seen in Chromium with a stand-in for the server.
- **Ships with:** the page (engine image). The live build 8093645c has the fault.
