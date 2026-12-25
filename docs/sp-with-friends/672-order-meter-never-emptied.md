# 672: the script order meter never forgot an actor

- **Status:** fixed on `ot3-fan-bl-longsession`, needs a server (peer image) rebuild
- **Ticket:** OT3-1979
- **Severity:** low (slow memory growth on a world that runs for weeks)
- **Where:** `server/src/core/scriptorders.ts`, `withinRate`

The limit on script orders (6 a minute per character, actor and kind) kept one row for each such combination and removed
none. Actors made at run time get a new id each, so the map had no upper limit.

**Fix:** past 4096 rows, those whose newest order is over a minute old are dropped. Such a row counts for nothing: the limit
looks back one minute. The next sweep waits until the map has doubled. Rows still counting are never dropped, or the limit
would lift.

**Proof:** `server/test/scriptorders.test.ts`, 40,000 orders on new actors: 40,001 rows before, under 4,200 after; and an
actor at its limit is still refused after 9,000 others crowd the map.
