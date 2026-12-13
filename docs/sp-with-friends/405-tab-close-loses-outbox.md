# 405: a closed or crashed tab lost the outbox's un-acknowledged one-shots

- **Where:** `openmw/files/data/scripts/mp/outbox.lua` (OT3-278 one-shot outbox), `openmw/apps/openmw/mwmp/luabindings.cpp`.
- **Ticket:** OT3-1803 (child of OT3-1063). Severity: high (quest progress lost, rolled back at the next login).
- **What:** the outbox kept un-acknowledged one-shots (journal stages, story globals, faction/crime changes, topics,
  map, item gains) in the page's Lua memory only. Finding 404 fixed the in-game Exit; every other way out lost the
  tail: the tab closed (the beforeunload prompt accepted, Ctrl+W), the tab or browser crashed, a mobile browser killed
  a background tab, or a dead link (up to 12 s of silence before the client notices) followed by a close. The next
  page started with an empty outbox, and the login's sync rolled the character back to the server's older state.
- **Reproduce:** write a stage, close the tab before the Ack (one RTT; longer behind the 20/s pace or on a stalled
  link), log back in: the stage is gone.
- **Why not flush on pagehide:** `sendBeacon` / `fetch keepalive` carry HTTP only; a WebSocket send from pagehide is
  not guaranteed to leave, and a crash runs no handler at all.
- **Fix:** the durable tail is written through to `localStorage` (`omwmp:outbox:<characterId>`, new
  `mp.setOutboxJournal` / `mp.getOutboxJournal`) on every change. Only character facts named by record or quest id
  are stored (JournalEntry, GlobalVarUpdate, FactionUpdate, CrimeUpdate, TopicsLearned, WorldMapExplored, ItemGain)
  and only plain values; object-addressed events (container ops, locks, spawns, script locals, record net ids) name
  things a later session may number differently. The next page's first Welcome restores the entries above the
  server's ack, under their original seqs, before the sync, so `quests.lua` keeps them locally ("not acknowledged
  yet") and the replay carries them to the server (dedup by `oseq`, which the server persists per character). A tail
  the server is already past (its ack covers the newest stored seq: another session, or a lost ack) is dropped;
  another character never gets it; the ack clears it.
- **Server side of an abrupt close:** checked, no change: each event is applied as it arrives and `oseq` is persisted
  with the doc; the crash grace/resume covers the socket, not what never left the page.
- **Proof:** Lua runner, "finding 405" checks (4 failed on the old code). Needs an engine rebake (client Lua + C++).
  No scenario yet (a harness scenario would close a tab between send and Ack; s1707 is free for it).
