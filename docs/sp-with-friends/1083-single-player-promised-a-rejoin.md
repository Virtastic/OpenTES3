# 1083: single player was told "your character is saved and you rejoin where you were" beside a Reload button

- **Where:** `play/waitoverlay.js` (the waiting notice at the bottom of the game page).
- **What:** the notice was written for the online game and showed the same in single player:
  - when some game data did not arrive it said the character is saved and a reload brings the player back to the same
    place, with a Reload button that also switched off the page's question about unsaved progress. In single player a
    reload goes back to the last save.
  - without a network it said "You are offline. The game will carry on when your connection returns." for as long as the
    network was away, and offered the same Reload after 90 seconds. The free demo and a player's own files need no
    network at all, and a reload without one ends on the browser's offline page.
- **How to reproduce:** start the free demo, switch the network off, wait 90 seconds, press Reload.
- **Who:** single players on a laptop or phone that loses its network, and players of the hosted copy when a read fails.
- **Severity:** medium: play since the last save is lost by following the page's own advice.
- **Root cause:** the poller had no notion of single player.
- **Fix (OT3-2162, page only):** in single player "offline" is said only while a read is waiting for the network, with no
  Reload button. Failed reads say "Check your connection. Save your game, then reload the page.", and the Reload button
  leaves the page's own question about unsaved progress on. Online is unchanged.
- **Proof:** `server/test/spwaitoverlay.test.ts` runs the page's script with a fake clock (the two single-player tests
  failed first, the online one passed before and after); `wasm-build/waitoverlay.test.mjs` still passes. Not seen in a
  browser.
