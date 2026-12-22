# 1094: /play showed the proxy's bare 502 while the server restarted

- **Where:** `deploy/Caddyfile` (`handle_errors`).
- **What:** somebody who opened `/play` by a bookmark or a link, or reloaded it, during a restart got the browser's own empty
  "502" page and had to guess that waiting helps. The front page has said so since finding 1084; this is the direct way in.
- **Who:** everybody who plays online, for the minute or two of each restart.
- **Severity:** low to medium.
- **Root cause:** `/play` is served by the gateway, which is what is down.
- **Fix (OT3-2404):** the proxy answers `/play` with a small page of its own ("Morrowind Online is restarting") that tries again
  every 10 s and links to the front page. The status is 503 instead of 502, because the CDN puts its own page over a 502.
  Every other path keeps the plain error it had: the game reads those itself.
- **Proof:** `server/test/playdown.test.ts` reads the block. **The syntax needs `caddy validate`, and the behaviour one look with
  the gateway stopped; neither was possible here.**
