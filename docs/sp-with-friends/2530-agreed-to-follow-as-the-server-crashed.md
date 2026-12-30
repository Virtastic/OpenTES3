# 2530: "travel together", said as the server crashed, was refused afterwards

- **Where:** `server/src/core/quests.ts` (`noteTalk`, `talkBefore`, `takeDroppedTalk`), `PlayerDoc.lastTalk`.
- **Seen:** not in a run; found by reading what a restart of the server loses (OT3-3517). 1445 names it as left.
- **What the player sees:** somebody agrees to be led, and the server goes down in that moment. Afterwards the journal says they are on their way, and they stand there for good.
- **Root cause:** the page says both things again to the next server. The stage is taken. "They follow me" is taken only from a talk the server knows of, and which talks were cut is written by an orderly stop alone. 28 speakers of
  the game say that line once (414).
- **Who:** whoever has such a talk open when the server is killed, or when a stop takes too long and is cut short. **Severity:** medium, rare; an escort quest stops for good.

## Fix

Whom a character began to talk to last is on their record. The next server admits from that talk what it would after an orderly stop: once for each kind, in the first minute after the login, for six hours (1445). That holds after an orderly stop too, and for a talk that had ended
normally: the last speaker only, and nothing the page could not have said during that talk. A modified page
gains nothing: it could have said the same during the talk.

## Not covered

- The talk began less than about two seconds before the crash.
- The page was closed as well and did not keep the order: 1442.

## Proof

`deadfollow1442.test.ts` ("2530"). Not run, not played. Server rebuild.
