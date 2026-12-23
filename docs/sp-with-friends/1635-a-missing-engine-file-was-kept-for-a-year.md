# 1635: a missing engine file answered "not found, keep this for a year", and the CDN kept it

- **Where:** `deploy/Caddyfile`, the rule for `/e/*` and `/demo/*`.
- **What:** the engine files lie under a name made from their content, so they may be kept for a year. The rule looked at the
  address only. A file that is not there got the same line with its 404.
- **Seen live, 2026-12-23:** a made-up address under `/e/` answered 404 with `max-age=31536000, immutable`; the second request was a
  HIT at the CDN. Browsers keep such an answer as well, and no purge reaches those.
- **When it hurts:** each version holds only its own engine. A tab that is still loading the old one while the new version is live
  leaves "not found" under the old address, and after a **rollback** that address is the right one again. The other way round
  when a version that was rolled back is shipped a second time. Then the game does not start for whoever gets the kept answer.
- **Who:** anybody, after a rollback. **Severity:** high for what it does, and only then. The live version has it.
- **Fix (OT3-2876, engine image rebuild: the Caddyfile):** the year only for a file that exists; a missing one under these two paths says
  `no-store`.
- **Left:** the old version still has the old rule. If the release is rolled back and the same build shipped again, purge
  `/e/<HASH>/openmw.js` and `/e/<HASH>/streamfs.js` first (runbook 5.6). The CDN keeps neither `openmw.wasm` nor `openmw.data`.
- **Proof:** `server/test/caddycache1635.test.ts`, run with Caddy 2.11.9 (`CADDY=<path>`; without it only the file is read). The same
  run shows the pages of findings 1094 and 1632 for the first time in a real Caddy.
