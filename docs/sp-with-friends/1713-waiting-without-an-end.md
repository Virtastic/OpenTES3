# 1713: waiting for a server that does not answer had no end

- **Where:** `server/web/play.js` (the sign-in page), `play/launcher.html` (the username, the characters, Play).
- **What:** a server that takes a request and does not answer it (stuck, or a line that dropped without a word) left
  1. the sign-in page on "Checking how this server signs people in…", with no button; it asked three things one after
     another, and two of them only decorate the page (the server's name, whether the game is installed);
  2. the character screen on "Loading…", or on "Opening the world…" with Play greyed out;
  3. an empty page where the username is checked.

  Seen in Chromium for 20 s each with nothing changing; none of them had a limit of its own, the proxy's or the
  browser's is minutes away. And a sign-in page that did get a refusal (too many requests) said "This server has no
  sign-in method switched on yet. Its operator can turn one on"; one that got no answer said "Try again in a moment"
  without anything to press.
- **How to reproduce:** a server that accepts the connection and stays silent.
- **Who:** everybody who arrives at such a moment; most likely on a release night. Not counted live: a page that waits
  sends nothing. **Severity:** medium.
- **Root cause:** `fetch` has no time limit, and only the front page had been given one (finding 1084).
- **Fix (OT3-2861):** every request there ends: 20 s, opening the world 30 s, export and erasing the account 60 s, what
  only decorates 8 s and without holding up the rest. Then the texts that were already there, each with something to
  press; the sign-in page got a "Try again". Nothing is asked again by itself, so many people at once send no more
  than before. The gateway answers these requests at once by its code; it was not measured with 200 people arriving.
- **Proof:** `signindoor.test.ts`, `wayin1711.test.ts`; in Chromium with a silent stand-in server, before and after.
- **Ships with:** the page (engine image) and the server image, in either order. The live build 8093645c has the fault.
