# 1811: the simulator's navmesh file could grow to 2 GB

- **Where:** `server/src/core/gamedata.ts` `buildPeerSettings`; the engine's default for `[Navigator] max navmeshdb file size` is 2 GB.
- **What:** live it went from 109 MB (9 December) to 175 MB (22 December) in 23.4 hours of play. People who spread over the whole island fill
  it far faster than they fill our own databases.
- **Who:** the disk of a shared machine. **Severity:** low.
- **Fix (OT3-2976, server rebuild):** 1 GB. When it is full the engine keeps nothing new and computes such ground at each visit, as it does at
  the first one (read in the engine's code, not run).
- **Proof:** `server/test/gamedata.test.ts`, test 1811 (the setting is written).
