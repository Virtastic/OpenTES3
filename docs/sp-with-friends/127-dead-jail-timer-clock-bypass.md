# 127: the dead server jail timer (m7 jail()/isJailed) let a hand-made request move the sender's clock (OT3-1591)

- **Where:** `server/src/core/m7.ts` (`jail()`, `sentences`, `isJailed`, the `reason === 'jail'` branch);
  `server.ts` wiring into `stuck.ts` and `social.ts` (`jailed` refusals).
- **What:** no client sends `WorldTimeRequest {reason: 'jail'}`. Jail days arrive as a rest from
  world.lua's jump detector (finding 126). The branch was not harmless, though. A hand-made 'jail'
  request put up to 720 h on the sender's own clock offset and went around `[rules] timeSkip`
  ("off" refuses rests), the cure-cause note and the time-skip bookkeeping (OT3-968). Because
  `isJailed` was never true, the /stuck and summon "jailed" refusals could never fire either. Jail is
  instant in the engine, so they guarded nothing.
- **Who:** nobody honest. A modified client only.
- **Severity:** low.
- **Fix:** the following are removed: the jail timer, `isJailed`, the `jailed` refusal in stuck.ts and
  social.ts with their test rows, and the dead strings `srv.jail.served` and `srv.stuck.{refuse,cancel}.jailed`
  (regenerated strings.lua and l10n.js). A 'jail' request is now an unknown reason, and worldtime.ts drops it.
  The client-side `cl.social.fail.*.jailed` strings stay. They are unused but harmless.
- **Proof:** worldtime.test.ts "a hand-made jail time request moves no clock" fails on the old code
  (the 48 h landed on the offset). stuck, party, social, l10n, redteam-client and worldtime: 184 pass. Lua runner 4240 pass.
  Peer rebuild. The engine rebake only regenerates strings.lua.
