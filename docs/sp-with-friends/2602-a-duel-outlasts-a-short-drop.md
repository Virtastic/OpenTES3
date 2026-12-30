# 2602: a duel outlasts a short drop

- **Where:** `server/src/core/pvp-consent.ts` (`suspend`, `rejoin`), `connection.ts` (leave and join), `server.ts`.
- **Seen:** not in a run; found by reading what a dropped line loses (OT3-3520).
- **What the players see:** the connection of one of them drops for some seconds. The duel is over, the other is told "left", and the one who comes back is told nothing.
- **Root cause:** a duel was kept by session, and the end of a session ended it.
- **Who:** two players in a duel. **Severity:** low.

## Fix

- A duel outlasts a short drop: at most 30 seconds, never longer than a session can be resumed, counted from the first drop. The ten minutes of the duel run on.
- While it waits, the duel gives nobody the right to strike, neither can begin another duel, and `/stuck` is refused, as in a duel.
- Back in time: it goes on as it was. Nothing is said in the chat (no added notices); the server's log has a line.
- Too late: it ended as when somebody leaves. The other is told when the grace is over, the one who comes back at the login.
- A death of either side in the meantime decides it, as in the duel.
- Leaving with the menu, a kick and a moderator's `/pvpoff` end it at once, as before. The flag still goes with every relog.
- A restart of the server still ends every duel.
- Whoever fell on the dead line has lost, also with no wait for the respawn. A block made while the duel waits ends it when both are there.

## Proof

`server/test/duelheld2602.test.ts`: the module by itself, and two clients on a real server. Run on 27 December, 11 green; not played. Server image only.
