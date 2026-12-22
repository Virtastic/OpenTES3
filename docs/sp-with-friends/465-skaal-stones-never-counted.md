# 465: a friend credited a Skaal stone never counted it, and the ritual never ended

- **Where:** `server/tools/scan-quests.mjs` (`parseScript` `globalSets`), `server/src/core/quests.ts` (`creditGlobals`).
- **Who:** a party doing BM_Stones together (the Bloodmoon main quest). Alone, or beside strangers: not affected.
- **What:** each of the six standing stones' scripts writes its ritual's 100 (BM_Water, BM_Earth, BM_Trees, BM_Beasts,
  BM_Sun, BM_Wind) and a BM_Stones stage (60-70) beside one `set stones to ( stones + 1 )`. At `stones == 6` a stone writes
  BM_Stones 80. A friend standing beside the one who finished a stone was credited the ritual's 100, but not the count.
  Their own stone answers only while the ritual is at 70 (50 or 40 for two of them), so their count stayed one short for
  good: BM_Stones 80, and every Bloodmoon main quest after it, never came, unless the friend was also handed 80 itself.
- **Root cause:** the scanner knew `g + 1` and read the bracketed `( g + 1 )` as an expression credit cannot repeat, so the
  tables had no count for these 12 stages.
- **Severity:** high (main quest stuck).
- **Fix (OT3-1870):** one pair of brackets is read through. The count is handed on **once per writer**: one stone writes two
  stages with one count, and a double count would step over the `== 6` test. The ledger is the items' own (096),
  `creditedItems`, as `<writer>|global:<name>`.
- **Proof:** `questcredit.test.ts` "finding 465" and, over the retail files, `questaudit-mq.test.ts` "hands on what its line
  counts" (12 stages on the old scanner). Peer rebuild (tables and server). No engine rebake.
- **Not repaired:** a character already credited a ritual without its count stays short. Nothing in the record says which.
