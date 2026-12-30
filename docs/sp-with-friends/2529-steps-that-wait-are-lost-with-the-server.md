# 2529: steps that waited for a friend were lost with the server

- **Where:** `server/src/core/quests.ts` (`saveWaiting`, `loadWaiting`), `server/src/server.ts`; the file `waiting-steps.json` in the data directory.
- **Seen:** not in a run; found by reading what a restart of the server loses (OT3-3516). 1562 names it as lost.
- **What the player sees:** two friends share a quest. One page still loads while the other takes the next steps. The server restarts once more (a rollback, a second fix, a crash). The friend who loaded never gets those steps, and
  because steps must follow each other, nothing of that quest any more.
- **Root cause:** the steps kept for somebody who is away or loading (1560, 1562) were in memory only. So were the values a credited friend still waits for while the other has a message box open (1270).
- **Who:** friends. After every restart all pages load again, so a second one within minutes is where it happens. **Severity:** medium, rare; the quest stops for the friend.

## Fix

What waits is written to a file whenever it changes (every two seconds at most) and at the stop, so a killed server leaves it as well. The next server reads it, and leaves it there until its own first pass
has written what still waits (found when all the January mends were read together: it was deleted as it was read, and a server that
ended while it was starting lost the steps). What is older than 30 minutes no longer counts, as before. A
friend who comes back with another character gets nothing of it. A file that is cut off is ignored and does not keep the server from starting.

## Not covered

- A killed server: the last two seconds.
- A step that waits for a friend who is going through a door in that moment (2200) was lost by both, a killed server and an orderly stop: finding [2592](2592-in-the-door-as-the-server-ends.md).
- A server killed within two seconds after the steps were given may give them a second time. A step the friend's journal has already is passed over.

## Proof

`reloading1560.test.ts` ("2529", four: stopped, killed, the values, a server that ends while it is starting). Not run, not played. Server rebuild.
