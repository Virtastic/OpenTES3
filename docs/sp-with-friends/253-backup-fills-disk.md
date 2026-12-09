# 253: the hourly backup could fill the live disk

- **Where:** `server/tools/backup-sqlite.mjs`.
- **What:** each run `VACUUM INTO`-copies every `.db`/`.sqlite` into a staging dir under `--out`
  (by default `<data>/backups`, the same filesystem the worlds write to), then tars them, and only
  after that trims old archives. About twice the data size is written every hour with no check.
- **Who is affected:** everyone in the world. The VPS sits at about 97% disk.
- **How to reproduce:** run the backup with less free space than twice the data: the staging copy
  takes the last of the disk, and the worlds' writes then fail with SQLITE_FULL (players.db
  sweeps retry; `world_global` writes were dropped before finding 252).
- **Severity:** medium.
- **Fix (OT3-1710):** before staging, the tool checks the free space on `--out` against twice the
  data size plus `--min-free-mb` (default 256). Short of it, it refuses: exit 1, nothing staged,
  `backup-status.json` not refreshed, so `omwmp_backup_age_seconds` alerts. The players keep playing.
- **Proof:** `server/test/backup-diskfull.test.ts` (fails before). Peer image rebuild (the tool ships in it).
