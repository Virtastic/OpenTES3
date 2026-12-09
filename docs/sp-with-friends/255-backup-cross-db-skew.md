# 255: the backup copied each database at a different moment (OT3-1718)

- **Where:** `server/tools/backup-sqlite.mjs` (the hourly cron and the deploy's step-5 backup).
- **What:** every `.db`/`.sqlite` file was copied one after the other with `VACUUM INTO`, which takes seconds on a large world.db. A container take or put moves a value between world.db (the cell) and the shared players.db (the pack), in three steps (`persist/atomic.ts`). If players.db was copied before step 2 and world.db after step 3 (the intent row already deleted), the archive held the item in neither place. In the other order, it held the item in both. No intent or redo row was left, so boot recovery had nothing to repair.
- **Who is affected:** every player whose take, put, pickup or drop landed inside the backup window, once a restore happens (host loss, a bad deploy, the operator's restore). The item vanished, or was duplicated.
- **How to reproduce:** `server/test/backup-consistent.test.ts`, second test. players.db is copied, a take commits on both files, then world.db is copied: the copies hold 0 of the 1 item.
- **Severity:** high. Players lose items silently, or the economy gains duplicates, on the one day the backup matters.
- **Root cause:** each file had a consistent copy of its own, but the copies were not taken at the same instant. The write-ahead records only cover states a crash can produce, and a crash stops every file at one instant.
- **Fix:** `server/tools/snapshot-dbs.mjs`.
  1. Take `BEGIN IMMEDIATE` on every database, in sorted order. No commit can land anywhere.
  2. Pin a read snapshot on each database from a second connection (WAL).
  3. Release the locks. They are held for milliseconds, and the server's writers only wait on their busy_timeout.
  4. Copy each pinned snapshot with `node:sqlite` `backup()`, which reads inside the open read transaction.
  5. Set each copy to rollback-journal mode. `openDb` turns WAL back on at boot.

  The archive is now the state of a kill -9 at one instant, which `Atomic.recover` repairs. This needs node >= 22.16; the tool refuses without `backup()`.
- **Proof:** `server/test/backup-consistent.test.ts` (it fails before the fix: no `snapshotDbs`, and the per-file copy loses the item). These still pass: backupsqlite, backup-diskfull, backuprestore, restoredrill, upgraderehearsal, offboxbackup.
- **Status:** fixed (server tools only; the peer image ships them).
