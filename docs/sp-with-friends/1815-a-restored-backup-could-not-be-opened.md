# 1815: after a restore the server could not open one database

- **Where:** `server/tools/restore-sqlite.mjs`, used as `docs/PLAYTEST-OPS.md` "Restore" says.
- **What:** `docker run --entrypoint node` runs as root, and so does the hourly backup. What was put back belonged to root, for its owner only.
  The server runs as user 1001. The start script gives it the data folder only when the folder itself belongs to somebody else, and that one is right.
- **Seen:** the documented command on made-up data in a container of the game's image: `players.db` and `world.db` "unable to open
  database file" for user 1001.
- **Who:** everybody, on the night a backup is needed. **Severity:** high.
- **Fix (OT3-3061, server image):** what root restores is given to the owner of the data folder.
- **Proof:** the same command with the fix, in the same container: user 1001 opens and writes three databases. `server/test/backupnight1815.test.ts`
  holds it where tests run as root; elsewhere it is skipped.
- **Older images** have the fault still: `docs/PLAYTEST-OPS.md` has the `chown` for them.
