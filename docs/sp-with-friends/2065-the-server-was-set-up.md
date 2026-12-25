# 2065: "This server is not set up to run the game", said by a server that is

- **Where:** the game page, `play/index.html`, the check before the start (`not-isolated`).
- **What:** the game needs a page that the browser keeps apart from others. When it was not, the page said the server was at fault: "Nothing
  on your side will fix it: tell whoever runs this server." The server sends what is needed with every page (asked again on 2026-12-23:
  eight addresses, all right). So something on the way took it away: most likely an add-on, a school's or an office's network, or a phone
  with little memory. The visitor was told not to try anything.
- **Live, 2026-12-10 to 12-20:** 7 refusals, 5 visitors: two on ChromeOS, one in Chrome and one in Edge on Windows, one on an Android phone.
  None of them started a game. Two loaded the page again and were refused again, so a reload by the page itself would not help.
- **Who:** few people, but those have no other way in. **Severity:** medium. Not a matter of script classes.
- **Fix (OT3-3169):** the panel names the likely causes and what to try: a private window without add-ons, another browser, another
  network; and only if it is the same everywhere, whoever runs the server. The log gets one line that says what the server answered when
  asked again and what the browser made of it, because the old line could not tell whose side it was.
- **Not known:** what it was for these five. The new line will tell.
- **Proof:** `server/test/preflight.test.ts` (the words, and the page's own function with the right answer, a bare one and none). Seen in
  Chromium 159 on a page served without the protection: the panel, and the new line in the log.
- **Ships with:** the page (engine image).
