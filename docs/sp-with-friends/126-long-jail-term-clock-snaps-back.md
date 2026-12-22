# 126: a jail term over 30 days never reached the server; the prisoner's clock snapped back (OT3-1590)

- **Where:** `openmw/files/data/scripts/mp/world.lua` `tickClock` (the local-jump detector).
- **What:** the engine jails for `max(1, bounty / iDaysinPrisonMod)` days (`worldimp.cpp goToJail`,
  retail iDaysinPrisonMod = 100) and advances the clock by the whole term (`jailscreen.cpp`). The
  detector sent a `WorldTimeRequest` only for jumps of at most 720 h (the server's cap per request,
  `worldtime.ts MAX_ADVANCE_HOURS`, `m7.ts MAX_PERSONAL_HOURS`). A bounty over 3000 (three murders)
  jails for more than 30 days: the jump was never reported, and the next slew (delta >= SNAP_HOURS)
  snapped the prisoner's clock back the whole term. Skills were lost as in vanilla, but the days were
  not served: the character's clock offset, DaysPassed timers and day-counting quests never moved.
- **How to reproduce:** get a bounty of 4000, pick "Go to jail" (40 days). The clock reads 40 days
  later for a moment, then returns to the day of the arrest; no `time.personal` line on the server.
- **Who:** any character with a bounty over 3000 who goes to jail, alone or with friends. Friends are
  unaffected (the term is the prisoner's own clock offset, OT3-108).
- **Severity:** medium-low.
- **Fix:** a local jump of up to a year (a 36,500 bounty) is sent as several requests of at most
  720 h each (`worldmp.requestParts`); the server applies each to the prisoner's own offset.
  Larger jumps are still a desync and the slew takes the world's time.
- **Proof:** Lua runner "a 40-day jail jump goes out as requests within the 30-day cap (finding 126)"
  drives the real detector: 2 requests, 960 h. On the old code: 0 requests. Engine rebake needed.
- **Also seen, no defect:** `m7.ts jail()` / `isJailed` is dead code (no client sends
  `reason = 'jail'`; jail time arrives as a rest). Jail is instant in the engine, so the summon check
  that reads `isJailed` loses nothing. Skill loss is the prisoner's client only, per character.
