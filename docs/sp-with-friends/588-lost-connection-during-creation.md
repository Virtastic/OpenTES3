# 588: a connection lost during character creation froze the game without a word

- **Where:** `play/index.html`: `netLostWatch`, reached only through `noticeWatch`.
- **What:** while the game redials, input is held from the first instant. A player with a character sees the
  "Reconnecting" screen after 5 seconds. The code behind it ran only once the character existed, so a new player on the
  prison ship or in the Census office stood in a game that ignored every key, with nothing on screen, until the
  connection was back.
- **Who:** new players whose connection drops during creation for more than 5 seconds. **Severity:** medium.
- **Fix (OT3-2008):** the same screen after the same 5 seconds during creation.
- **Proof:** `reconnectquiet.test.ts` (1 new test, failing before) runs the page's own lines against a clock. Page only.
  Not run in a browser, and not seen in the live log as such: it does not record what is on the screen.
