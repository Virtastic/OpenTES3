# 1812: the hourly clean-up of old character snapshots read the whole table while everybody waited

- **Where:** `server/src/persist/playerstore.ts` `pruneExpired`.
- **What:** a copy of each active character is kept every ten minutes for seven days. Once an hour the old ones were deleted on the server's
  loop, by reading every row.
- **Measured** (laptop under load): one day of 256 people, 36,864 rows, 638 MB: 91 to 162 ms with nothing to delete, 101 to 197 ms for an
  hour's worth. It grows with the table, so a full week is worse.
- **Who:** everybody, a hitch once an hour, after a busy day. **Severity:** low.
- **Fix (OT3-2977, server rebuild):** an index on the time (migration `009-snapshots-ts`, an index only) and at most 100 rows at each sweep of
  45 s: 0.1 ms with nothing to delete, 4 to 7 ms for 100 rows.
- **Proof:** `server/test/longrun-retention.test.ts`, test 1812.
  The live build 8093645c opens a file with the index and plays on it (`upgraderehearsal.test.ts`, the images-only rollback, run on this
  change with the unlisted field `leftOn` of finding 1721 let through).
