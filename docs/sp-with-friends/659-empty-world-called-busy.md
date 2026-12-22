# 659: The only player of an empty world was told it was at capacity

- **Where:** `server/src/core/simadmit.ts` (`SimAdmission.judge`, `[simPeer] admitMinSimReal`).
- **What happened (live, 2026-12-11, once):** a player left a city and came back six seconds later at
  another place. Nobody else was in the world and the sim peer held no cells, but its last 30 seconds had
  run at 0.79 of real time (the load of the city). The floor is 0.9, so the player was sent to the queue,
  and from there into finding 658.
- **Who is affected:** whoever comes back, or switches character, right after a heavy place, most of all
  when few people play. **Severity:** high for that person: they cannot get in.
- **Fix:** a simulator that holds no cell is never busy, since there is nobody to protect. With somebody in
  the world the valve works as before.
- **Proof:** `server/test/simadmit.test.ts` ("finding 659", failed before the fix).
- **Needs:** server rebuild only. OT3-2026.
