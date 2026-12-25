# 1084: the front page left a visitor without a word: a bare 502 during a restart, an empty page in an old browser

- **Where:** `play/launcher.html` (the chooser at `/` and the character screen), `server/web/play.html` (the sign-in page).
- **What:**
  1. "Morrowind Online" went straight to `/play`. That page comes from the game server, so while the server restarts,
     which every release does, the visitor got the proxy's bare 502 page.
  2. Play on the character screen during a restart said "Unexpected end of JSON input. The multiplayer server may be
     unreachable, ...".
  3. A browser without `AbortSignal.timeout` (Safari before 16, Chrome before 103, Firefox before 100) showed an empty
     page: the script stopped before it showed the cards, so the page that names the browsers that work was out of reach.
  4. With scripts blocked every page was empty, or stayed on "Checking how this server signs people in…".
- **How to reproduce:** stop the server and press "Morrowind Online"; block scripts for the site and open it.
- **Who:** 1 and 2: everybody who arrives during a release. 3 and 4: few. The live log cannot count them, because a page
  that never ran its script sends nothing.
- **Severity:** high for 1 on a release night, low for the others.
- **Root cause:** the chooser assumed the server is there, and the script used a newer browser call without a check.
- **Fix (OT3-2233):** the card asks the server first. If it is away the card's own status line says "Can’t reach the
  server right now. Try again in a minute." and the next press asks again; a server that is only slow is not treated as
  away. The character screen says "The server did not answer. It may be restarting. Try again in a minute." Requests in an
  old browser go without a time limit. Both entry pages have a text for blocked scripts.
- **Ships as:** page only, except the text in `server/web/play.html`, which needs the server image.
- **Proof:** `server/test/chooserstart.test.ts` runs the chooser's own script against a server that is up, away and
  answering 502 (failed first). In headless
  Chromium 159 and Firefox 161: with the server away the card says so and the page stays, and the next press after it is
  back opens the sign-in page. The texts for blocked scripts were seen in Chromium. The old browsers themselves were not run.
- **Not covered:** a bookmark of `/play` itself still gets the proxy's 502 while the server restarts. That needs an error
  page in `deploy/Caddyfile`, which could not be checked here (no Caddy on this machine outside Docker).

**Game proof:** s2147 (not run by the harness yet). Its steps ran on 2026-12-22 in headless Chromium against a real server without a sim peer,
with the engine of e737b7183: with the server away the card said so, and with it back the same
press led in. On the page from before the fix the same steps fail under this number.
