# 585: the box that ends a session spoke in internal words

- **Where:** `play/index.html` (`mpErrorModal` and the failure watch), `server/src/l10n/en.json` (`cl.fail.*`).
- **What:** when a session could not start or ended for good, the box said for example "disconnected for flooding (byte
  rate limit exceeded)", "sign-in was refused (resume token expired or unknown)", "protocol mismatch (internal error)"
  or "joining failed (a client error; it was logged)". It did not say what to do. A player who lost the connection in
  the middle of a fight read "Can't join multiplayer". Where a reload is the answer there was no Reload button. The
  server's words went into the page as HTML, so a "<" typed in a ban reason broke the sentence.
- **Who:** everybody whose session fails. **Severity:** medium.
- **Fix (OT3-1963):** one plain sentence for each case that says what happened and what to do. The server's own words are
  shown only where they are written for the player (why they were removed or banned, how full the world is), as text;
  the rest goes to the browser's log. A lost connection after playing is "Disconnected". A server that does not answer,
  a restart, a full world or a problem while joining has Reload as its first button.
- **Proof:** `failurescreen.test.ts` (3 more tests, failing before) runs the page's own code for every code the client
  knows. Page only: the client Lua carries the same table, but the box reads the page's copy.
- **Not changed:** the server's text for a player removed after repeated crashes of the world ("world simulator
  crashes; staff have been notified").
