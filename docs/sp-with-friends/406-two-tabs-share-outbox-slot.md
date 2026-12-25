# 406: two tabs share the 405 outbox journal slot; a superseded tab overwrote the new tab's tail

- **Where:** `openmw/files/data/scripts/mp/outbox.lua` (finding 405's localStorage journal), `net.lua` (SessionDisconnect).
- **Ticket:** OT3-1804 (child of OT3-1063). Severity: medium (lost quest progress after a crash; a kicked session's events replayed).
- **What:** localStorage is per origin, so `omwmp:outbox:<character>` is ONE slot for every tab of the character. Opening
  the character in tab B supersedes tab A (newcomer wins, A gets SUPERSEDED) and B's first Welcome takes A's tail, which
  is right. But A's page keeps running behind its "logged in from somewhere else" modal (or, on a dead link, does not
  know yet), and any one-shot its scripts queued called `persist()` and rewrote the slot with A's queue. If B then
  crashed or closed, B's own un-acknowledged tail was gone, and the next page replayed A's events: writes from a
  session the server had already ended. The same for a KICKED or BANNED page.
- **Reproduce:** tab A plays; open the same character in tab B; let a script in A queue a global/stage (or click in A
  before the close arrives); close B before its Ack; log in: B's stages are missing, A's appear.
- **Fix:** every stored journal is signed with a per-page `tab` id; a page claims the slot at its own Welcome (after the
  405 restore), and a later `persist()` that finds another tab's signed journal stops storing for the rest of that
  session. `SessionDisconnect` SUPERSEDED/KICKED/BANNED calls the new `outbox.onEnded()`: that page stores nothing more.
  Transient closes (SHUTDOWN etc.) keep storing.
- **Server side, checked, no change:** one session per character (connection.ts: the newcomer supersedes the sitting
  session and revokes its parked resume ticket), and `oseq` dedup is per character, so two tabs cannot both write the doc.
- **Proof:** Lua runner "finding 406" (3 of 5 failed on the old code). Needs an engine rebake (client Lua). Scenario
  candidate: s1708 (two clients on one character via the same profile).
