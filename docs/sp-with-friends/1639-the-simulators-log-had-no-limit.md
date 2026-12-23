# 1639: the simulator's own log file grew without a limit

- **Where:** `openmw/components/debug/debugging.cpp` `setupLogging` opens `<peer-config>/openmw.log` once and writes to it for as long as the
  simulator runs. Nothing rotates it. The server's own copy of these lines is folded and rotated (`server/src/core/simpeer.ts`); this file is not.
- **What:** live it held 17.5 MB after 13 days with 23.4 hours of play: 0.43 MB for each hour somebody plays (7.4 MB of it is written with
  nobody there). 256 people for a day would be about 2.6 GB (projected, not run). A script error that repeats for each creature and frame has
  no bound at all. The file also went into every backup.
- **Who:** nobody until the disk is full; then everybody (finding 1813 says what happens). **Severity:** high for a long, full night.
- **Fix (OT3-2974, server rebuild):** `server/src/core/peerlog.ts`: every 30 s, if the file takes more than 64 MB on the disk, its last 8 MB are
  kept as `openmw.log.1` and it is emptied in place. The engine writes on; `ls -l` then shows a large size, `du` the true one.
- **Proof:** `server/test/peerlog1639.test.ts` with a writer that never closes the file. Not yet run beside a real simulator.
