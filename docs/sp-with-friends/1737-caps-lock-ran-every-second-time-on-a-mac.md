# 1737: on a Mac Caps Lock (Always Run) worked only every second press, in Firefox once

- **Where:** `play/index.html`, block MACKEYS.
- **What:** Caps Lock switches Always Run by default. On a Mac one press of the key is one event: Chrome and Edge send
  `keydown` when the lock goes on and `keyup` when it goes off; Firefox sends `keydown` each time and never `keyup`
  (`widget/cocoa/TextInputHandler.mm`). The game switches on a press, so Chrome's `keyup` did nothing, and in
  Firefox the key counted as held from the first press on.
- **What the player sees:** Always Run answers every second press; in Firefox once, then not again until the window
  loses the focus.
- **Who:** everyone on a Mac. **Severity:** low.
- **How found:** by reading Firefox's source and reports on Chrome; not seen live.
- **Fix (OT3-2801, page):** on a Mac each event of the key becomes one whole press, as SDL's own Mac code does.
  While chat or another field of the page has the keyboard it stays out of the game.
- **Proof:** `server/test/mackeys.test.ts`. Not run on a Mac.
