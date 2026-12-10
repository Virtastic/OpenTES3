# 331: an operator cell reset dropped merchants' levelled restock entries and each character's plant roll

- **Ticket:** OT3-1763 (child of OT3-1063)
- **Where:** `server/src/persist/cellstore.ts` (`resetCell`)
- **What:** A cell reset (`[cellReset]`, off by default, or the admin `resetCell`) rebuilds each container row field by field. It left out the newer fields: `levStock` (OT3-1608: a merchant's restocking levelled entries), `soldSeen` and `stripped` (in the carry-forward path), and each character's `views[c].roll` (OT3-1607: their own plant roll).
- **Effect:** `levStock` is seeded only on a row's first open, and the row lives on, so the merchant never restocked its levelled stock again. Without the roll, a character's rolled herbs were judged as deposits against the shared roll: they were kept through the reset and the plant never regrew for that character. Players' own deposits and personal stashes were already kept, so nothing a player put away was lost.
- **Reproduce:** Reset a cell holding a merchant with `levStock`, or a plant view with a `roll`. Both fields are gone afterwards.
- **Who:** Worlds whose operator turns on `[cellReset]`.
- **Severity:** low (off by default; no player items lost)
- **Fix:** Carry `levStock`, `soldSeen`, `stripped` and the view `roll` through. In the restock path, a plant view is judged against and refilled to its own roll.
- **Proof:** `server/test/cellresetkeeps.test.ts`: all 4 tests failed before the fix. Server only; no rebake.
- **Status:** fixed, unbaked
