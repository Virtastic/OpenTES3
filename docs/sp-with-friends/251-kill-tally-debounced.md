# 251: a character's kill tally waited 10 s for its write

- **Where:** `server/src/server.ts` `world.setCharacterKills` (`bump`), fed by `worldstate.ts` deaths (shared and phase-copy deaths).
- **What:** the per-character tally (`doc.kills`, GetDeadCount / Dead dialogue filters) was written `'debounced'` (`EQUIP_DEBOUNCE_MS`, 10 s). OT3-278 moved every one-shot progress write, kills by name, to `'soon'` (1.5 s). The death is the sim peer's report, so no client `oseq` write carries the killer's or the credited friend's doc with it. A kill with no storied `dead` fact (written `soon`) had nothing else to carry it either.
- **Who:** the killer and their credited party, on a world crash (not a graceful stop: `close()` flushes everything) within 10 s of a kill. On the next session the server's `WorldKillCount` puts their count back one, while the engine had counted it, so a "kill N of X" gate can stay short.
- **Severity:** low (crash-only, a 10 s window).
- **Fix (OT3-1701):** `'soon'`.
- **Proof:** `server/test/killtally-flush.test.ts` (fails before). Server only: peer image rebuild, no engine rebake.
- **Checked and fine in the same hunt:** SIGTERM path (gateway waits for worlds; world `close()` drains tracked writes, `atomic`, every store; deploy stops with 60 s); journal stages from the client (`'debounced'`, but the `oseq` stamp's `soon` write takes the whole doc, and the ack waits for the disk); peer and party-credit journals (`'now'`); facts (`soon`, same doc as the character save, so never split from it); trades (one `players.db` transaction, `invSrv` on resume); mail escrow (same transaction as the pack); container/pickup moves (`Atomic` intent + redo across `world.db`/`players.db`).
