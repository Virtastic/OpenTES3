# 1735: Firefox on a Mac: a blow while sneaking opened the inventory

- **Where:** `play/index.html`, block CTRLCLICK.
- **What:** Ctrl is sneak. Release builds of Firefox on macOS report the left button with Ctrl held as the right
  button (`button` 2, while `buttons` says 1): `mouseDown` and `mouseUp` in Firefox's `widget/cocoa/nsCocoaWindow.mm`,
  behind the setting `dom.event.treat_ctrl_click_as_right_click.disabled`, which is on in Nightly only. Chrome and
  Edge report the left button.
- **What the player sees:** sneaking and attacking opens the inventory. Ctrl pressed or let go during a blow
  makes the press one button and the release the other: the weapon stays drawn back.
- **Who:** Firefox on a Mac, everyone who sneaks with the default keys. **Severity:** medium.
- **How found:** by reading Firefox's source; there is no Mac here, so it was not seen live.
- **Fix (OT3-2799, page):** such an event on the canvas is held back and sent again as the left button. A real right
  click (`buttons` 2, or 3 with the left one held) is left alone.
- **Proof:** `server/test/ctrlclickmac.test.ts` (the page's own block with a model of SDL's buttons). Not run on a Mac.
