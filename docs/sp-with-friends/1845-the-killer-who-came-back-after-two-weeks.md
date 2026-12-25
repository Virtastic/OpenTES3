# 1845: who came back to a quest enemy's body after more than two weeks found nothing, and he stays dead for them

- **Where:** `server/src/core/worldstate.ts` (`bodyLies`, `bodyWaits`, `bodyAged`, `noteFarBody`).
- **What:** finding 1840 let a body wait 14 days while something is on it that there is one of (the Daedric Crescent, the ash vampires' amulets,
  the only key of a chest). After that it went, and its killer has the enemy dead for good: there is no second try.
- **How to reproduce:** kill Lord Dregas Volar, log out before the search, come back after 15 days.
- **Who:** whoever takes a holiday. **Severity:** medium (rare, but for ever).
- **Live:** worse: the build of 2026-12-09 does not have finding 1840 either (read).
- **Fix:** such a body waits until its killer has taken the thing. The rest of what was on it goes after 14 days, and a body without such a
  thing after six hours, as before. Something that was handed over or taken is not put back.
- **In the original** the clock stands while nobody plays.
- **Proof:** `server/test/bossbody1720.test.ts`, one case, fails on the code before. The replay of finding 1844: a stranger who killed everybody on day 1 and first searched on
  day 16 lacked 24 things on the code before, and lacks none now.
  Not played in a browser. Server rebuild.
- **Ticket:** OT3-3097.
