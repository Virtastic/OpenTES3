# 1103: the end of a long World, Global or guild chat line was cut off without a word

- **Where:** the chat field in `play/index.html`; the limits are in `server/src/core/chat.ts`.
- **What:** the server cuts a line that many hear (World, Global, a guild's channel, and Say while it reaches the whole
  world, which is the default) at 256 characters. The field took 1024 for every channel. The end of a long line was gone
  for everybody, also in the writer's own chat.
- **How to reproduce:** type 300 characters in World and press Enter.
- **Who:** whoever writes long lines. **Severity:** low.
- **Root cause:** the limit came with the flood rules on the server; the field kept the older, larger one.
- **Fix (OT3-2222):** the field stops at what the channel carries. A line typed for one channel and sent on another that
  carries less goes out up to a space, and the rest stays in the field for the next Enter.
- **Proof:** `chatlength.test.ts` (3 tests, all failing before; one sends full lines through a real server). Not run in a
  browser.
- **Ships with:** the page only.
