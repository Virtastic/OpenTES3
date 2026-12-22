# 423: a browser extension's exceptions are logged as the game's

- **Where:** `play/index.html`, the `error` and `unhandledrejection` handlers.
- **What:** the page reported every exception thrown in it, also those of extensions and user scripts.
- **Live:** `Cannot read properties of undefined (reading 'currentSrc')` x105 with its stack x105, one
  session: a Tampermonkey user script's own key handler, `chrome-extension://` in every frame.
- **What the player sees:** nothing (the debug log, if they switched it on, opens itself). It buries
  real client errors, and an extension's "out of memory" at boot would have restarted the game.
- **Who:** nobody's game; the client log. **Severity:** low.
- **Fix:** an exception whose file, or first stack address, is an extension's is said once per page as
  an ordinary line. The game's own error under an extension's call is still reported whole.
- **Proof:** `clientpageerrors.test.ts` (failed first). Page only: no engine rebake. OT3-1830.
