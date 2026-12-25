# Every place in the server where a timer asks the clock

A timer runs on one clock, `Date.now()` reads another. Two things go wrong between them:

- **A hair early.** A timer can wake up to a millisecond before `Date.now()` has reached the time it was set for (778 of 4000 counted, Node 26; the
  server's image runs Node 22, not counted there). A callback that then asks "is it time?" and does nothing if not, is skipped. Finding [2005](2005-the-first-in-the-list-got-nothing.md).
- **The clock is set.** A time service, or a machine that slept, sets `Date.now()` back or ahead. Timers do not notice. A time kept before is then in the
  future, or suddenly long ago. `server.clock_set` in the log says when and by how much (new with [2077](2077-the-clock-set-back-throws-everybody-out.md)).

Read on 23 December 2026 on `d73247616`: all one-shot timers (some 75 places) and every comparison with the clock in `server/src`. Rows with a finding are counted or tested; the others are read.
**Rule for new code:** a wait that lives and ends in the running server uses `steadyNow()` (`core/clock.ts`); time that fills an allowance uses `msSince()`;
a time that is stored stays `Date.now()`, and its timer asks again (`rest > 0`) or does not ask at all.

## 1. One-shot timers that ask the clock

| Timer | Skipped if a hair early? | What was lost | Does anything ask again? |
|---|---|---|---|
| a death's quest thing (`questloot.ts`) | **yes**, 329 of 2000 | the thing, until the next join | now: when it is due ([2005](2005-the-first-in-the-list-got-nothing.md)) |
| a respawn (`deathwait.ts`) | no | nothing; clock set back: dead for as long as the step | yes; now at most the whole wait ([2117](2117-waits-as-long-as-the-step.md)) |
| "nothing may hurt this player" (`protection.ts`) | no, asks again | clock set back: unhurt for as long as the step | now a clock nothing sets (2117) |
| a quest person somebody else killed stands up (`rest_rise`, 100 ms to spare) | no | clock set back in those two seconds: dead for the others for as long as the step | yes, every 2 seconds (`sweepVariants`); now a clock nothing sets (2117) |
| a refused room (`refused_cell`, 20 ms to spare) | no | nothing | yes: a refusal sets the timer again; the room list itself: [2078](2078-the-walker-pulled-back-to-one-spot.md) |
| the cell state asked for too often (`resync`) | no, it sends in any case | clock set back: held back for as long as the step | now nothing is owed (2077) |
| a dead body leaves the page (`late_hide`), effects of an unnamed cause (`capture_held`), a position without a cause, a talk that turns into a fight | no: they count or do not ask | nothing | not needed |
| a ride whose line died (`ride_lost`), a steps' credit missed (`missed_steps`, 8 s) | no: they only drop what is minutes old | nothing | the next join |
| orders and walks (`scriptorders.ts`), the clock of the weather's copies (`ghosts.ts`), the outbox, the file line, the mark of a debt | no | nothing | yes, each sets itself again |
| Dagoth Ur's strength after a fight (`deathweakens.ts`, 1 s to spare) | no | clock set back more than a second: weakened until the next blow or fight | the next fighter report |
| the handover between two simulators (`cluster_freeze`, 20 ms to spare) | no | nothing | yes, every 2 seconds |

## 2. One-shot timers that ask nothing

Trades (away, offer, table), the body left behind in a fight, a downed player's bleeding, revive and giving up, presence, the friends' "gone" line, chest and corpse answers
(`seed_*`, `fork_corpse`, `container_put_wait`), equipment (`equip_recheck`), replays, the hand-over of rooms, death scenes, story movies, the plain respawn, saves
(`players_soon`, `players_debounce`: what is not written then is written by the 45-second sweep). Early or late by a millisecond makes no difference, a set clock neither.

## 3. What comes round again

Every `guardedInterval` / `beat`: saves, escorts left alone (120 s), forks, cell and NPC returns, the area valve and the line before a full world, simulator health, parties without a
leader, mail, weather. A hair early costs one round (0.5 to 15 seconds). Clock set back: later by the step; nothing is lost.

## 4. Allowances that fill with time (clock set back)

| Allowance | What a negative time did | Now |
|---|---|---|
| messages and bytes of a line (`SustainedBucket`) | from about 5 seconds on everybody who says anything is thrown out: 128 of 500 at 5 s, 493 at 6 s, all at 8 s | 0 ([2077](2077-the-clock-set-back-throws-everybody-out.md)) |
| a pack's and a skill's rise | what was there before fell: a skill from 30 s on, a pack from 60 s on | 0 (2077) |
| moves, actor moves, inputs, blows, casts, chat, whispers, help calls, script effects, water, sign-in tries, page logs | refused for as long as the step | 0 (2077) |
| the text log of chat, the page logs' bytes | stand still for the step; the line itself is said, the log keeps a count | left as it is |

## 5. "In the last so many seconds" (clock set back)

| Window | What a time in the future does | |
|---|---|---|
| the spot a walker's pace is reckoned from | pulled back to one spot for as long as the step | mended ([2078](2078-the-walker-pulled-back-to-one-spot.md)) |
| the rooms entered in the last ten seconds | no new room for as long as the step, then thrown out | mended (2078) |
| a line's last sign of life (`ws.ts`) | back: a dead line is kept. **Ahead by most of a minute: every line is dropped, the simulator's too** | mended (2117) |
| "he struck him just now", "she spoke to him just now", credit for a kill, a cause for a rise, a move, a cure | counts as just now for as long as the step: the player gets the credit | harmless |
| 60 things put down a minute, spawns, a script's liking, letters an hour, invitations, duels, party calls | the count is kept longer: refused only at the cap | harmless for a step of seconds |
| a trade's hold on the pack | ends with the page's own answer; only a page that never answers is held longer | harmless |
| bodies that lie for a time, quest NPCs who come back, escorts left alone, the area valve's longest wait, somebody who falls and stands up for a quest (`fellNow`, 4 s), a quest enemy whose body nobody has looked at yet (`unreadSince`, 10 s) | later by the step | harmless |
| busy, just arrived (`busy.ts`) | left in peace longer, by the step, for who is just then in a window or at a door | harmless |

## 6. The clock set ahead

Not asked for, and only read: what ends at an hour ends at once. Bodies and their loot, escorts left alone, idle players (only with `afkKickMin`). A stored thing a quest owes is handed out
early, not lost. A machine that was asleep for that long has the same effect, rightly.

## 7. `performance.now()` beside `Date.now()`

`performance.now()` measures (beats, round trips, the stalled loop, the writer's slices) and is nowhere compared with a `Date.now()`. `steadyNow()` starts at the same hour as
`Date.now()`, so a line in a log or a status page still reads right.
