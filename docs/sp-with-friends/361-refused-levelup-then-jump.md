# 361: a level-up after a refused quick one read as level_jump and quarantined an honest player

- **Ticket:** OT3-1772 (child of OT3-1063). **Area:** anti-cheat false positive, progression.
- **Severity:** high (an honest account is quarantined for a day: no sales, drops or puts).

## Where
`server/src/core/playerstate.ts` `handleLevel`.

## What, and how to reproduce
Finding 039 lets a quick second level-up through when the stored count of skill increases backs
it. When it cannot (no stored count: an older client, or a malformed count dropped by
`parseLevelProgress`), the second level-up is refused as `level_rate`. Nothing corrects the
client: it keeps the higher level, retries three times inside the window and stops. Its next
level-up past the window declares two above the stored level, which is `level_jump`, the one
anomaly in `DECLARED_STATE_ANOMALIES` (server.ts), so the account is quarantined.

## Fix
The server remembers the highest claim it refused for its rate (`Player.levelRefused`). Only a
claim one above the stored level, or one above the last refused claim, is remembered. A later
claim no higher than that claim plus one is a rate-held step: one level lands per window, the rest
is refused as `level_rate`, and the client says it again. Anything higher is still `level_jump`.
Nobody levels faster than one level per window, which was already the bar for a cheater.

## Proof
`server/test/levelrefusedjump.test.ts`: failed with `level_jump` before the fix, 2/2 after;
levelquickstep, declaredstate and every test that sends PlayerLevel pass. Server only: no engine
rebake, peer image rebuild to ship. No scenario.
