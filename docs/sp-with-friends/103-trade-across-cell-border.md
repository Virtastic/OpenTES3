# 103: friends side by side across an exterior cell border could not trade or duel

- **Where:** `server/src/core/trade.ts` (request, accept), `core/pvp-consent.ts` (duel ask), `net/connection.ts` (cell change).
- **What:** "standing together" was the same cellKey. Vvardenfell's exterior is a grid of 8192 u cells, and Seyda Neen
  (-2,-9 / -3,-9), Balmora and Vivec straddle borders. Two friends a metre apart across one were told "You can only trade
  with someone standing in the same place as you", a duel challenge was refused too far, and a step across the border with
  a trade window open ended the trade ('moved').
- **Reproduce:** A at (-16400, -73000) in -3,-9, B at (-16300, -73000) in -2,-9; A asks B to trade: too_far.
- **Who:** any two players trading or duelling outdoors near a border. **Severity:** low (friction, no loss).
- **Root cause:** a cell key compared for equality where a distance was meant.
- **Fix (OT3-1559):** `standTogether`: the same cell, or neighbouring exterior cells with the two within `BORDER_REACH`
  (1024 u). `Trades.cellChanged` ends the trade 'moved' only when the mover no longer stands with the other side. Interiors
  are unchanged (an interior is its own place). Server only.
- **Proof:** `server/test/tradeborder.test.ts` (fails on the old code: the ask is refused); `tradeendtext.test.ts` scan
  extended to `this.end(p, ...)`.
