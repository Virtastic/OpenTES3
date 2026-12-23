# 1830: a click on the restart screen pressed a button of the window hidden behind it

- **Where:** `play/index.html`: `#loading` and the hold of the reconnect screen.
- **What:** "The server is restarting" and "Reconnecting" cover everything, but let every click through. With the Social
  window open behind them, a click beside the box in the middle pressed what lay there unseen: Block, Mute, Trade, a
  switch of the settings.
- **How to reproduce:** open Social, Players; let the server restart; click where a Block button was.
- **Who:** somebody who has Social open in a restart and clicks while waiting. **Severity:** low (rare, but a friend is
  blocked without a word). Not seen live.
- **Root cause:** the screen was made click-through when windows still stood above it.
- **Fix (OT3-2933):** the screen takes the clicks as long as the connection is away; the first loading and doors as before.
- **Proof:** Chromium with a stand-in server, the page without its engine, a real mouse click: before, `BlockAdd` was sent
  through the screen; now nothing, and the same click works once the player is back. `ticketinplace.test.ts`.
- **Ships with:** the page (engine image). The live build 8093645c has it (same style rule).
