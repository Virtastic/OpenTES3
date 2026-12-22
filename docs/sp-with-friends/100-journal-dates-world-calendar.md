# 100: journal entries were dated on the world calendar, not the character's own

- **Where:** `server/src/core/quests.ts` (`logEntry`, the dated log of backlog 257, replayed by JournalSync).
- **What:** under `[rules] restClock = 'character'` (default, OT3-1096) a rest moves the resting
  character's own calendar, and their engine dates the entries it writes on it. The server stamped
  the stored log with the WORLD calendar, so after a relog the rebuilt journal moved every entry
  earned after a rest back to the world date: a friend who rested 30 days saw later entries dated a
  month before what they read earlier, and before entries earned before the rest.
- **Reproduce:** rest 24 h thirty times, finish a quest stage, note its date, relog: the date is 30 days earlier.
- **Who:** every player who rests or waits. **Severity:** low (journal dates; nothing gated on them).
- **Fix:** `logEntry` stamps the world calendar plus the part of the character's rest offset their
  clock applies (`worldtime.ts clockOffsetHours`, the rule of `m7.ts offsetBody`'s `clock`), for the
  writer and for each party-credited member on their own clock. Test: `server/test/journalclock.test.ts`
  (fails on the old code). Server only (no rebake).
