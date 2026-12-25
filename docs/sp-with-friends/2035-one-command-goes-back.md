# 2035: going back took four commands in the right order

- **Where:** docs/RELEASE-2026-12-25.md 5.6, by hand, at night, with the site down.
- **What:** stop both, copy the config with the right time stamp, move two tags, start both. A line that died in between left a half; the old
  images under the new pin let nobody in; and done before the release had begun it went one version too far back.
- **Who:** everybody, if the rollback is needed. **Severity:** high.
- **Fix (OT3-3114, script):** the deploy command with `--rollback <build>` behind it. `deploy/lib/rollback-host.sh` runs in one piece on the server and
  finishes there without the laptop. It goes only to the build named, puts back the config that build last ran with (or the one pin line),
  keeps the copy for `after-rollback.mjs` (finding 1921), and says "ok" only when both containers run the old images and answer. A second time it
  stops nothing. The script's own rollback is the same code. The data stays as it is.
- **Proof:** `server/test/deploylinedies1819.test.ts`, the tests named 2035. Not run on a server.
