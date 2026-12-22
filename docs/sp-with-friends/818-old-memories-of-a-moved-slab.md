# 818: a sim peer that starts was told the old "already moved" of things that stand where they always stood

- **Where:** `server/src/core/worldstate.ts` (`cellStateBody`), `server/src/server.ts` (`sharedWaits`).
- **What:** the first visit after a restart, in a world that has been played for weeks. Shishi's skull is dead and the slab
  is shut; a trader's bar door does nothing, or swings the wrong way.
- **Cause:** nobody saves where a script moved a thing to. The script's memory of it was saved: `doOnce` 2, `open` 1, a timer
  past its end. Finding 187 stopped filing those values and drops a character's own old ones when they are sent. The
  shared world has a record of its own for what the sim peer's scripts say with nobody behind it (Shishi's slab takes 5 s;
  a player's touch counts for 3 s), and its old values still went to every sim peer that started, and to clients.
- **Live:** not looked at (save format and code only). The values could be filed until hotfix 13 (2026-12-09), the timers
  until the next release: their half of finding 187 is not live yet.
- **Reproduce:** `server/test/oldlocals818.test.ts` (failed before).
- **Who:** everybody, in a room where such a value was saved. **Severity:** high at Shishi, low for the bar doors.
- **Fix:** the shared record is sent without the values that are never filed, as a character's own is.
- **What the first visit after the release looks like** for a place that stands wrong today. No staff step is needed:

| place | saved today | first visit after the release |
|---|---|---|
| Shishi's slab; the 13 bar doors | the script's memory, not the place | both fresh: shut, and the skull or door works |
| Holamayan's cover | the same | shut; opens at the next dawn or dusk |
| Nchuleftingth's wall | "hidden" for everybody once a second visit was made; else the crank's memory | gone, or it stands and the crank works (819) |
| Akulakhan's, Arkngthand's and Dagoth Ur's cranked doors | at most a turn cut short | the turn runs to its end, which sets the doors shut |

- **Kept:** nothing is rewritten in the save. The old values stay there unread, so a rollback finds them.
- **Proof:** the test, on a real server with a scripted sim peer. Server rebuild. OT3-2505.
