# 1874: a Khajiit's Eye of Night was counted as a cast that was not paid for

- **Where:** `server/src/core/castcheck.ts`, `server/src/server.ts`, `server/tools/gen-content-table.mjs`.
- **What:** the observe-only cast check counts a spell with no magicka spent near it as `unpaid`, powers excepted. The Khajiit's
  racial Eye of Night is a spell on its record, not a power, with the cost 0: every use was counted and written to the log
  (`combat.cast_implausible`).
- **Who:** every Khajiit who uses it. **Severity:** low: nothing is refused today; it would be the first false refusal on the day the
  check is switched on, and it hides real ones in the count until then.
- **Fix (OT3-3025):** the content table marks spells whose fixed cost is 0; they are treated like powers.
- **Proof:** `server/test/eyeofnight1874.test.ts` (both tests failed before; one reads the retail files and is skipped without them).
  Peer image rebuild, because the table is generated there. No scenario has run.
