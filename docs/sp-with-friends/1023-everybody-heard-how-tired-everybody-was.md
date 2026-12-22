# 1023. Four times a second everybody was told how tired everybody else was

- **Where:** `server/src/core/playerstate.ts` (`handleAvatarStatsBatch`), new `server/src/core/farbars.ts`.
- **Who is affected:** everybody in a crowded place: the server's time, and each browser's Lua.
- **Severity:** high for 100 players and more; no wrong behaviour.
- **Ticket:** OT3-2361.

## Cause

The sim peer reports a body's bars when they differ from the last report, up to four times a second. Running drains
fatigue and standing gives it back, so nearly everybody's differ nearly always. Each report went to every player in
the nine cells around. In the bench with three crowded towns that was 7,300 of 20,900 messages a second for 100
players and 29,700 of 61,700 for 200, about 150 events a second in each browser, each run through the global script
and the body's own script.

Nothing shows another player's fatigue or magicka. A watcher's client uses the fatigue of a friend's body for the
knockout (below 0) and for the flinch and the sound of the watcher's own punch, which must land within reach.

## Fix

A player within 1500 units (about 21 m, some ten times a melee reach) hears every report, as before. Everybody
farther away hears it at once when health, one of the maxima or the speed has changed, on a fall or a block, or when
the fatigue passes zero; the mere drift of fatigue and magicka they hear once a second. Somebody who has just come
into view, and everybody after the player has changed cells, is told everything first.

The bars the server keeps, those of the player's own client (`SelfStats`) and the party's do not change.

## Proof

- `server/test/farbars.test.ts`: 40 random lives of 400 reports each: health, maxima, speed, falls, blocks and the
  fatigue's sign are never a report late for those far away, and nothing is older than a second and one report. With a
  real server: the player beside the runner hears all 12 reports, the far one 2 at most (12 before the fix), and a
  wound at once.
- The bars, knockdown, werewolf and partial-claim tests pass (60).
- What it saves: `docs/CAPACITY-2026-11-16.md` section 9.

Read, not measured: what the browser gains. The harness has not run with it.

Server only: no rebake, the peer image carries it.
