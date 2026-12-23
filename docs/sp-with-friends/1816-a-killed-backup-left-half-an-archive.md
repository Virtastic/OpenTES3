# 1816: a backup that was killed left its copy of all data for ever, and an archive nobody could trust

- **Where:** `server/tools/backup-sqlite.mjs`.
- **What:** the archive was written under its final name from the first byte, so one cut short would look like the newest good one and push
  an older one out. The copy of all databases beside it (`snap-<time>`) was removed only by the run that made it.
- **Seen:** a backup killed after 0.9 s left 32 MB of copies there after the next good one too. That night's archive had been finished by its
  `tar`, which outlived it; half an archive under the final name is read in the code and shown with a stand-in `tar`.
- **Who:** nobody until a restart of the container meets a backup; then the disk, and whoever restores. **Severity:** medium.
- **Fix (OT3-3062, server image):** the archive gets its name when it is whole; what a dead run left goes two hours later.
- **Proof:** `server/test/backupnight1815.test.ts`, two tests 1816.
