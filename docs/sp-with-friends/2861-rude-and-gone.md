# 2861: rude and gone: nobody left to block or report

- **Where:** the Players tab, `play/index.html`.
- **What:** to mute, block or report somebody goes from their row in the Players tab, and the tab lists who is here. Finding 1710 keeps the row of
  somebody who leaves while the tab is open. Whoever left before it was opened had no row, although their words were still in the chat, and the
  server takes a block or a report of somebody who is away.
- **Severity:** medium.
- **Fix (OT3-3811):** a freshly opened list ends with those who said something in the kept chat, or wrote one of the letters, and are not here any
  more: at most 30, newest first, marked offline, with the same buttons. No new window, no new text.
- **Proof:** `playerrows1709.test.ts`: written, not run. Not played. Live has it (read in `40fbfa0f6`).
- **Ships with:** the page (engine image).
