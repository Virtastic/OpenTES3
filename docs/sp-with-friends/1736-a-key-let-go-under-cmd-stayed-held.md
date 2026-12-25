# 1736: on a Mac a key let go while Cmd was down stayed held: the character walked on by itself

- **Where:** `play/index.html`, block MACKEYS.
- **What:** macOS browsers get no `keyup` for a key that is let go while Cmd is held (Firefox bug 1299553; the same
  is reported for Chrome). The game learns of a release only from that event.
- **What the player sees:** W held, Cmd touched (it lies beside the space bar) or used for a screenshot, W let go:
  the character walks on until W is pressed again. The same with every other key.
- **Who:** everyone on a Mac. **Severity:** medium.
- **How found:** by reading, and from the browsers' bug reports; there is no Mac here, so it was not seen live.
- **Fix (OT3-2800, page):** when Cmd comes up, the page lets go of every key the game was given. A key that is
  still held is pressed again by its own repeat. Shift, Ctrl and Alt report themselves and are left alone.
- **Proof:** `server/test/mackeys.test.ts`. Not run on a Mac.
