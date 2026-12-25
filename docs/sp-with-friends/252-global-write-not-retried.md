# 252: a failed world_global or kill write was never retried

- **Where:** `server/src/persist/cellstore.ts` (`writeGlobalNow`, `bumpKill`, `flushAll`).
- **What:** both writes caught a failure (SQLITE_FULL / ENOSPC on a full disk, SQLITE_BUSY past the
  5 s busy timeout), logged it and forgot it. Nothing wrote `world_global` again until the next
  netId ceiling bump (128 ids later), `saveShared` or a content remap; a kill row stayed stale until
  the same record died again.
- **Who is affected:** everyone in the world. The production VPS sits at about 97% disk.
- **How to reproduce:** make the `world_global` write fail (test: a trigger that raises
  "database or disk is full"), hand out 300 netIds, let the disk recover, sweep: the ceiling on disk
  stays at 130 while ids up to 301 are live. A crash then restarts the counter below ids already in
  use, and the protocol assumes a netId is unique forever. World-shared quest state written by
  `saveShared` and a kill tally (GetDeadCount) are stale on disk the same way.
- **Severity:** medium (needs a failed write, then a crash before the next unrelated write).
- **Fix (OT3-1707):** the store remembers a failed global write and the failed kill refs; every
  sweep (`flushAll`) writes them again before it awaits the global write.
- **Proof:** `server/test/globalwrite-retry.test.ts` (fails before: ceiling 130 vs last id 301).
  Server only: peer image rebuild.
