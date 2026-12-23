# 1810: the hourly backup copied the simulator's navmesh, and could stop the simulator from keeping it

- **Where:** `server/tools/backup-sqlite.mjs`, `server/tools/snapshot-dbs.mjs`; `openmw/components/detournavigator/asyncnavmeshupdater.cpp`.
- **What:** `navmesh.db` (175 MB live, all our other databases together about 6 MB) is the simulator's store of walkable ground, which it can compute again. The
  backup took it along. It is not a WAL file and the simulator does not wait for a lock: a write that meets the backup's fails at once with
  "database is locked", and the engine then keeps no new ground until it is started again.
- **Who:** the simulator does the same work again for everybody, from the first backup that meets a write. The live server has no hourly backup
  installed, so this has not happened there. **Severity:** medium, once the hourly backup is on.
- **Fix (OT3-2975, tools in the server image):** the backup leaves out `navmesh.db` and `openmw.log`. A restore keeps the navmesh that is there.
  The deploy's plain tarball is made with the server stopped and still holds both.
- **Proof:** `server/test/backuppeerfiles1810.test.ts` shows the refused write, the archive without the files, and the navmesh after a restore.
- **Measured besides:** with 638 MB of records a backup took 22 to 29 s, of which it held the write locks for 8 to 32 ms. While it copied,
  single writes of a server beside it took up to 1.5 s, because the disk was busy (a laptop with other work on it). With 108 MB: 8 s, 0.2 s.
