# 1814: the age of the last backup always read "none yet"

- **Where:** `server/src/server.ts`, the collector of `opentes3_backup_age_seconds`.
- **What:** the backup writes `backup-status.json` into the data folder all worlds share. A world under the gateway looked for it in its own
  folder, `worlds/<world>`. So the number was -1 always, and the alert for a backup older than two hours could never fire.
- **Seen:** on the live server the file lies in the shared folder and only there, dated 9 December (the last deploy).
- **Who:** the staff, who would not learn that the hourly backup has stopped. **Severity:** medium.
- **Fix (OT3-3026, server rebuild):** the world looks in the shared folder.
- **Proof:** `server/test/backupage1814.test.ts`.
