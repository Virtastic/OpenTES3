# 2813: An update learns only after the game was stopped that there is no room for its backup

- **Where:** `deploy/deploy-compose.sh`, the check before an update (`deploy/lib/preflight-host.sh`), and `server/tools/backup-sqlite.mjs`.
- **What the player notices:** everybody is thrown out for an update that does not happen. The old game comes back after some minutes; nothing is lost.
- **Who:** everybody online. **Severity:** low: it needs databases of more than about 2.4 GB with the disk at its floor. They were some megabytes on 22 December; with a full world day and night
  they grow into gigabytes within a week (OT3-3754, written, not in the 1 January release).
- **How to reproduce:** read, not tried.
- **Root cause:** the check counted twice the two images and a floor of 5 GB. The backup, made after the game is stopped, wants twice the data on top and refuses without it.
- **Fix (OT3-3755; deploy scripts only; tests written, not run):** the check adds up the files the backup will copy, without reading them, prints twice their size, and refuses while the game still
  runs. Where the size cannot be learned it says so and does not refuse for it.
- **Proof:** `server/test/deploy-smoke.test.ts`, "OT3-3755". By hand the counting was right on a made-up data folder.
