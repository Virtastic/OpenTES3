# 1842: a body with nothing left on it opened the pack of the one who stands there for the next player

- **Where:** `server/src/core/worldstate.ts` (`forkCorpseAnswered`).
- **What:** somebody whom a quest's script brings in (the corprus stalker Danar under St. Olms) dies for his killers only, and stands there again for
  the next. When he had nothing on him but the quest's thing, which his killers are handed at once, they got no body of their own. The one on their
  screens stayed (finding 071), and opening it opened the pack of the one who had just stood up: the ring was in it a second time.
- **How to reproduce:** "gone missing" (EB_DeadMen): kill Danar, look at the ring in the pack, open the body.
- **Who:** everybody. **Severity:** low.
- **Live:** the build of 2026-12-09 has the same lines (read).
- **Fix:** the killers get a body of their own, empty, as anybody else's killers do.
- **Proof:** `server/test/phasecopyloot.test.ts`, last case (fails on the code before), and `roomoften1841.test.ts`. Not played in a browser. Server rebuild only.
- **Ticket:** OT3-2970.
