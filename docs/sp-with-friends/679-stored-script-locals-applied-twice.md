# 679: a second dropped connection after a reload put a running quest script's locals back

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`applyStoredTail`, `restoreScriptVars`), `outbox.lua`.
- **What:** findings 678 and 986 were written side by side. 986 gives a reloaded page the locals of a quest script out of
  its storage; 678 sees to it that what comes out of storage is applied once only, and did not know this new kind of entry.
  On a page that was reloaded on a dead link and then lost the link again before the server had confirmed the stored tail,
  the running script got its older locals back.
- **How to get there:** as 678: a connection that comes and goes. Reload, play on, drop again within the seconds the tail
  needs to be sent and confirmed.
- **What the player notices:** a quest that a running script drives goes back a step or stands still. The werewolf dreams of
  Bloodmoon (`WereChangeScript`, `dreamcount`) are the case 986 was made for. The server is told the older value too, so
  the next login does not put it right.
- **Severity:** medium: rare, but it stays.
- **Fix:** the stored locals of a script count as taken at the moment they are set on it. That can be seconds after
  RestoreDone (a far chest is awaited, the script has not started); a drop before that still brings them with the next
  restore. They are sent to the server as before.
- **Proof:** Lua runner, "finding 679" (in the block of finding 986): two checks failed before (1 instead of 2, on the
  script and at the server), pass after; a third holds the case of locals still waiting. Not run in a browser. Engine
  rebake, together with 678 and 986. OT3-2282.
