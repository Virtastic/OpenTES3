# 194: a trade moved one stolen mark per owner, not per copy

- **Where:** `server/src/core/stolen.ts` `moveStolen` (player trade in `trade.ts`, and the mail escrow).
- **What:** for each given stack the function moved `min(mark, n)` from every owner entry of that item id and never
  counted `n` down. One copy stolen from two owners carried both marks.
- **Reproduce:** steal one silver spoon from Arrille and one from Fargoth, then trade one spoon to a friend. The friend
  holds one spoon with two marks. The giver keeps one spoon with no mark, so the trade cleaned it.
- **Who:** friends trading stolen goods. The receiver's honest copy of the same id can later be taken as stolen
  (the engine registry is per id). The giver gets a laundering path.
- **Severity:** low.
- **Root cause:** the per-owner loop had no remaining-count.
- **Fix (OT3-1687, server):** at most `n` marks move in all, owners in list order. The marks are conserved.
- **Proof:** `server/test/stolen.test.ts`. The old test pinned 3 marks for 2 daggers; it now expects 2, and a new
  case checks the two-owner spoon.
