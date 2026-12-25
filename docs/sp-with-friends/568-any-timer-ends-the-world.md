# 568: one throw in any timer of the server ended the world for everyone

- **Where:** `server/src/core/beat.ts` and every timer of `server/src`; `net/connection.ts` `cleanup`; `net/http.ts` client log route;
  `core/simpeer.ts` output reader; `persist/playerstore.ts` `flushAll`, `flushKey`, `stageKeys`.
- **What:** finding 706 guarded one timer. The same held for 81 others: movement (some twenty times a second), cures, item sources,
  economy, combat summary, sim health, the saves, trades, duels, private fights, the wait of a dead player. A throw out of one, or a promise
  it left to fail, ends the process: everybody is on the reconnect screen, and again after the restart if a saved row caused it. So did:
  - a throw while one character left the world. Everybody else went with them;
  - a line posted to the client log, which needs no sign-in.
  Beside that: a character whose record could not be encoded stopped the save of everyone after them in the sweep, every time; and a
  trade that met such a record forgot that the other side still had to be written.
- **Who:** everyone. **Severity:** high if it happens. **No throw is known:** a guard, like 706.
- **Fix:** one guard for all of them. A pass that throws is counted (`opentes3_beat_failures_total`), named at most once a minute
  (`server.beat_failed`) and tried again at its next beat. The steps of a leave stand alone, so the character always leaves. A record that
  cannot be encoded is named once (`players.doc_unsavable`), stays marked for the next save and holds up nobody else.
- **Where going on is worse than a restart:**
  - Movement, the simulator's anchors and its health: with one of them dead the world stands still. One that fails at every try for 30 seconds
    is let through to the old way out: save, end, restart. Not in the first ten minutes of a process: there the restart did not cure it,
    and a world that restarts every half minute is worse.
  - Rows that belong together (the two sides of a trade, a chest and a pack): still all or nothing, and the caller is told.
  - Left as they were: the last save's own deadline (`main.ts`), and the exit of the simulator's process, where a throw means nobody
    would start it again.
- **Proof:** `server/test/timerguard.test.ts` reads the source for a timer without the guard, or a promise nobody looks at under one (81 in the old
  source); it also covers the rejection, the restart rule and the record that cannot be encoded. `server/test/beatguard.test.ts`: the leave.
  Not played. Peer image rebuild (server only).
- **Ticket:** OT3-2390.
