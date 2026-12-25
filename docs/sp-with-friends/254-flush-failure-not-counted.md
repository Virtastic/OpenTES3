# 254: a failed save never reached the "characters are not being saved" alert

- **Where:** `server/src/persist/playerstore.ts` (`applyStaged`, `batchWith`),
  `server/src/persist/cellstore.ts` (`writeKey`, `writeGlobalNow`, the kill write).
- **What:** the alert the runbooks name for this (`omwmp_persist_flush_failed_total > 0`,
  `deploy/monitoring/alerts.yml`, PLAYTEST-OPS, PLAYTEST-DRYRUN) counts only a flush that throws
  out of `timeFlush` or a players sweep that throws outright. These paths catch their own failure:
  a players transaction, a cell row (savepoint rollback, the sweep transaction then commits), the
  world's global doc and kill rows. On SQLITE_FULL (disk full; the VPS sits near 97%) or
  SQLITE_BUSY every save failed and the counter stayed at 0. Only log lines said so.
- **Who is affected:** every player, through the operator not being told.
- **How to reproduce:** make the table writes fail (test: triggers that raise "database or disk
  is full"), dirty a character and a cell, sweep: the counter does not move.
- **Severity:** medium.
- **Fix (OT3-1714):** each of those catches increments the counter (`store` = players or cells).
- **Proof:** `server/test/flushfail-metric.test.ts` (fails before). Server only: peer image rebuild.
