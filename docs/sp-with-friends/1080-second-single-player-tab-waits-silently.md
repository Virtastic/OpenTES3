# 1080: single player opened in a second tab waited for ever and did not say why

- **Where:** `play/index.html` (the single-player store block of the boot), `play/spsaves.js` (`holdRunning`).
- **What:** a running single-player tab holds a browser lock on its saves, so that two copies never write over each
  other. A second tab of the same game asks for that lock inside its boot and waits. The loading screen stayed on
  "Downloading the game engine, 185 MB received" for as long as the first tab was open.
- **How to reproduce:** open the free demo, wait until it runs, open the same address in a second tab.
- **Who:** every single player with the game open in a forgotten tab. In the live log of the last 400 hours 81 of 410
  demo starts never reached the game; 5 of those had a running demo of the same visitor beside them. The other 76 have
  other causes.
- **Severity:** medium. Closing the first tab always helped, but nothing said so.
- **Root cause:** the wait has no time limit and no callback, and the page had no text for it.
- **Fix (OT3-2159, page only):** after one second of waiting the loading screen says "Free demo is open in another tab"
  (or "Morrowind ...") and "Close that tab and the game starts here. Only one tab at a time can use your saves." The
  download lines behind it no longer replace it. When the first tab is closed the game starts by itself, as before.
- **Proof:** `server/test/spsecondtab.test.ts` (both tests failed first). In headless Chromium 159, with this page over
  the live engine files (541aa95e601e): the second tab showed the text, and started once the first was closed. Before the
  fix the same run showed only the download line. Not run in Firefox: the headless one here has no WebGL 2.
