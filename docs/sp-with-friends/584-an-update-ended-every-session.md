# 584: an update ended the session of everyone who was playing

- **Where:** `play/index.html`: the failure watch (`mpErrorModal`).
- **What:** a tab that is open while the site is updated dials back in with its old game. The server only takes the
  version it is set to (`[engine] enforce = "refuse"`, since 2026-12-04) and answers BAD_ENGINE, which ends the session
  for good. The player read "Can't join multiplayer: your game build does not match the server (engine hash ... differs
  from session's ...)" and had one button, back to the characters.
- **Why nothing caught it:** the page already reloads itself for a new version (OT3-1492), but only after the session is
  back in the world. That was enough while the server only warned. A server that refuses never lets it get that far.
- **Who:** every player online during an update. **Severity:** high.
- **Fix (OT3-1962):** a refused version reloads the page by itself, once for each version, after the settings are saved.
  The reload brings the new game and the character goes back into the world. If the same version comes back (a copy
  still held somewhere on the way), the box says the game was updated and offers Reload.
- **Proof:** `failurescreen.test.ts` (2 tests, both failing before) runs the page's own code. Page only. Not seen live:
  there was no update in the nine days of log. The first update after this ships still meets the old page in open tabs.

**Game proof:** s2147 (not run by the harness yet). Its steps ran on 2026-12-22 in headless Chromium against a real server without a sim peer,
with the engine of e737b7183: the page refused for its old build fetched the new game once and
the player was back in the world. On the page from before the fix the same steps fail under this number.
