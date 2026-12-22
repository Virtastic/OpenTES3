# 1158: a rejoin on the same page put a story global back and started a finished quest script again

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`reset`, `MP_GlobalVarSync`, `MP_GlobalScriptsSync`).
- **What:** the client looks at globals and running scripts only while it is joined. The engine runs on during a
  reconnect. A stage written then is kept (OT3-454), but a global a script moved was overwritten by the server's older
  value, and a script that had ended was still on the server's list and was started again.
- **What the player notices:** after a short connection loss a quest stands between two steps, or the last act of an
  ended script plays a second time.
- **Severity:** medium, rare: it needs a script to act within the seconds of the reconnect.
- **Fix:** on a rejoin of the same character on the same page, a global that moved since it was last seen stays and is
  reported; a script that was running and has ended is not started again and is reported as stopped. A stop still
  waiting in the outbox counts too, also on a reloaded page. Players only, never the sim peer.
- **Proof:** Lua runner, "finding 1158": 2 checks failed before, pass after. Engine rebake. No run in a browser yet.
  OT3-2182.
