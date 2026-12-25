# 1717: a server that did not answer in time was taken for a server that said no

- **Where:** `play/launcher.html` (`bootGame`, `ensureProfile`, the front page's question about the hosted files),
  `play/index.html` (the ownership check, the game's file list, the list of the server's mods).
- **What:** six questions choose the way on, and each read silence, a dropped line or the proxy's 502 as an answer:
  1. Play asks whether the server hands this player the game files. No answer within 8 s: "not this player", so an
     invited player, or one who had proven their files long ago, was sent to the ownership check.
  2. The ownership check read a refusal of its first question (a server error, too many requests) as "no files yet",
     the state that opens the upload. The second question usually corrected it.
  3. The check for a missing username went on without one: a new player walked in as "Outlander-…".
  4. The front page told a signed-in player "this account has no invite" when the question had no answer in 6 s.
  5. The game's own file list: no answer said "This server does not host a copy of Morrowind … Ask the operator to
     install the game data"; a sign-in cookie that could not be renewed for the same reason said "Your session has ended".
  6. The list of the server's mods: no answer meant "none", and the game went on with other files than the world.

  And when the world did not open, the message's only button left the page: sign-in, characters, all over again.
- **How to reproduce:** a gateway that is slow or restarting between the character screen and the game. The file
  question is the likely one: the first time after a restart the server walks the whole game folder to answer it.
  Measured by finding 1638 with 200 people at once: 65 s for that first answer, at most 4.7 s for every other request.
- **Who:** anybody who arrives then; most on a release night. Not counted live. **Severity:** high (an invited player
  asked to upload a game they need not own). The 8 s limit of 1 came with finding 1713 and was never live; without a
  limit, a dropped line or a 502 did the same.
- **Root cause:** `catch` and `ok === false` chose the path that belongs to "no".
- **Fix (OT3-2901):** any answer decides (200, 401, 403, 404). No answer, 5xx and 429 decide nothing: asked once more
  after 1.5 s with a longer limit (8 then 20 s before the game, 20 then 40 s in it, for the first word of the answer
  only). Still nothing: "The server did not answer. It may be restarting. Try again in a minute.", and OK leads back
  to the characters with Play ready; the game page offers its Reload. The username is asked for again before the
  world opens. A new player who comes back that way presses "Create character"; it does not start by itself, or
  the message would come round without end.
- **Proof:** `wayin1711.test.ts`, `ownupload1715.test.ts`, `filesrenew.test.ts`, `chooserstart.test.ts`,
  `chooser.test.ts`: the second question answered, neither answered, and each real answer. 1 also in Chromium and
  Firefox against a stand-in server without the game: silent once, in after 9.8 s with the hosted files; silent twice,
  the message after 29.7 s, OK, Play, in. The ownership check and the game page: only in the tests.
- **In a game run:** s2147 has a beat for 1 (the server fails once at that question, on the browser's own character screen, against a
  stand-in server). The beat alone, in Chromium: passes on today's page, fails on the page before the fix. It
  passed in the harness on 2026-12-23 (build 65b8c54f, WebGPU, first attempt).
- **Needs** finding 1638 (that first answer): without it everybody who comes right after a restart reads the message.
- **Ships with:** the page (engine image). The live build 8093645c has all six (1 without the time limit; the
  cookie of 5 is not renewed there at all, finding 586).
