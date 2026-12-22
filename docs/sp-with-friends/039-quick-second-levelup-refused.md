# 039: A second level-up seconds after the first was refused, and a third quarantined the account

| | |
|---|---|
| Category | progression, anti-cheat false positive, persistence |
| Severity | high when it happens: a lost level with its +5s kept, a doubled set of attribute points, a day's quarantine for an honest player |
| Who | a player with 20 or more skill increases banked who levels twice in a row (OK, T, Rest, OK). Typical after a training spree (a friend's gold makes that easy) or a long session without sleep |
| Status | fixed, unbaked: d02b98770. Peer (server TS) |
| Ticket | OT3-1063 (pass 13, queue item "save and quit mid-levelup") |

## Where

- `server/src/core/playerstate.ts` `handleLevel`: any step within `LEVEL_STEP_MS` (10 s) of the last accepted step
  was refused as `level_rate`.
- `openmw/files/data/scripts/mp/identity.lua` `MAX_FORGETS = 3`: the client resends a refused declaration three
  times, 1 s apart, all inside the window.
- `server.ts` `DECLARED_STATE_ANOMALIES = ['level_jump']`: `moderation.ts` quarantines the account (OT3-497).

## What happened

Morrowind takes iLevelUpTotal (10) off the count per level-up (`npcstats.cpp`), and the next sleep opens the dialog
again (`waitdialog.cpp`).

1. Level N+1 is accepted.
2. N+2, three seconds later, is refused. Its three retries are refused too.
3. Quit now: the stored level is N+1 with N+2's attributes, and the count still holds a level-up. The next sleep
   grants it again.
4. A third level-up before any skill rise is declared as N+3 against a stored N+1. That is `level_jump`, and the
   account is quarantined for a day.

The harness skips the rate (`ctx.harness`), so no scenario could reach this.

## Fix (d02b98770)

A quick step is taken when all three hold:
- the stored count already held another level-up (at least 10);
- the step is one level;
- the declaration's own count shows the 10 spent (at most `PROGRESS_STEP` left over from rises in between).

Everything else is judged by the timer as before: a step the count does not back, a jump, or a declaration without
a count (an older client). The count is the client's, as before, so nobody levels faster than the increases they
declared.

## Proof

- `server/test/levelquickstep.test.ts`:
  - 25 banked: levels 2 and 3, three seconds apart, are both kept. The old code refused level 3 as `level_rate`.
  - With 5 left, a third quick step is refused.
  - A count that did not go down, or no count at all, is refused.
- declaredstate, levelprogress-mp and every test naming PlayerLevel pass. tsc clean.
