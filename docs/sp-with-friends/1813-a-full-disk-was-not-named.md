# 1813: on a full disk the log named the wrong reason

- **Where:** `server/src/persist/sqlite.ts` `tx`, and the same lines in `recordstore.ts`, `leasestore.ts`, `layerrelay.ts`.
- **What:** SQLite undoes a transaction itself when the disk is full. The server's own ROLLBACK after it then threw "cannot rollback - no
  transaction is active", and that stood in the log as the reason, 108 times in a minute's test, for every failed save.
- **Who:** the person who has to find out at night why nothing is saved. **Severity:** medium.
- **Fix (OT3-2978, server rebuild):** the first reason is kept: "database or disk is full".
- **Proof:** `server/test/txreason1813.test.ts`.
- **What a full disk does** (a run with ten players in which every write to the data folder failed): nobody is thrown out, and chests, dropped
  things, journal and chat go on. Two sign-ins during it were refused with "login ticket expired or already used". When there was room again
  the server went on without a restart, and after a regular stop all ten records on the disk were complete, those of two who had left
  meanwhile included. A server that is killed or restarted while the disk is full loses what it could not write.
