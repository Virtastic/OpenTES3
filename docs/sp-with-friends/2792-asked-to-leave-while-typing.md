# 2792: with the chat or Social open the browser could be asked to leave the game

- **Where:** `play/index.html`: the page's keydown guard, and the style of `html, body`.
- **What:** in the game F5, Ctrl+R and Cmd+R do nothing to the page. With the chat or Social open they did: the guard steps aside there, so that it does not take letters away from the player who types, and it stepped
  aside for these keys too. F5 is the game's quicksave key, so a player who has just typed can well press it. On a touchpad a swipe to the side with two fingers is "Back" in Chrome, Edge and, on a Mac, in Firefox: over the game the
  canvas takes the event, over the chat, Social and the loading screen nobody did.
- **How it ends:** the browser asks "Leave site?". Cancel, and nothing is lost. The other button leaves the game: online the character is safe, in single player everything since the last save is gone.
- **Who:** both games; the swipe only with a touchpad.
- **Severity:** low to medium.
- **Found:** by reading (25 December 2026). Not seen on a computer.
- **Fix (OT3-3746, page only, not for 1 January):** the guard holds F5 and Ctrl or Cmd+R while a game runs, whatever is open, and takes nothing else. Before the game runs a box with a text field can be reloaded as before.
  `overscroll-behavior: none` on the page tells the browser not to turn a swipe into "Back"; the lists in the windows scroll as before.
- **Left:** the back button of the mouse is held already ([602](602-side-mouse-buttons-leave-the-page.md)); Alt+Left, the browser's own Back button and closing the tab still ask, as they should.
- **Proof:** `server/test/leaveoverchat2792.test.ts`, not run. To try by hand: open the chat, type, press F5; swipe right over the open Social window.
