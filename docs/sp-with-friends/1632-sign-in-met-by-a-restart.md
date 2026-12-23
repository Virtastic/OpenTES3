# 1632: coming back from Google or Discord while the game restarts ended on a bare 502

- **Where:** `deploy/Caddyfile`, `handle_errors`.
- **What:** finding 1094 gave `/play` a page that tries again by itself. The way to the provider and back
  (`/auth/google/...`, `/auth/discord/...`) is a page too, and still got an empty 502. Reloading it cannot help: the sign-in
  under way was in the old gateway's memory.
- **Who:** whoever is signing in during the minute of a restart of the game container alone, for example the second restart of an
  evening for a config line. **Severity:** medium. Found by reading. While a full deploy has both containers down, nothing of
  ours can answer.
- **Fix (OT3-2807, engine image: the Caddyfile):** these addresses answer with a page that says so and goes to `/play` after ten
  seconds, where one more press starts the sign-in again.
- **Proof:** `server/test/playdown.test.ts` reads the block. **Not run through Caddy** (none on this machine): the block has the form of
  the one from 1094, and the smoke test of the deploy, which starts the new engine image beside the live site, is the first
  time Caddy reads it.
