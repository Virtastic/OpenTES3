# 587: error screens before the game starts

- **Where:** `play/index.html`: the game-files step of an online start (`lockerStop`, was `bounce`) and the boot failures.
- **What:**
  - Every failure of the game-files step was titled "Sign-in needed", had no button and sent the player to the front
    page after 2.4 seconds: a browser that cannot run the game, a server that did not answer, a folder without
    Morrowind files. The words were "Could not reach your locker on the server" and "This server has no game manifest
    configured yet. Ask the operator to add one."
  - "Your game files are incomplete ... Reload to try again." had no button.
  - A crash showed the raw error ("RuntimeError: Aborted(...)") and spoke of saves to people playing online.
  - A failed download showed the internal address and error.
- **Who:** new players above all: this is the first thing they see when something goes wrong. **Severity:** medium.
- **Fix (OT3-1999):** each failure has its own title, one plain sentence and a button that does what the sentence says.
  Nothing goes away by itself any more, except the graphics restart, which says so. The raw error goes to the log.
- **Proof:** `bootscreens.test.ts` evaluates every error screen of the page, online and in single player, and checks for a
  button, internal words and a screen that leaves by itself. It listed 35 faults on the old page. Page only.
- **Read, not run:** the button of the box that ends a session should answer at once: the frame loop goes on behind the
  box, so the goodbye still reaches the server. If it does not, the button gives up waiting after 4 seconds.
