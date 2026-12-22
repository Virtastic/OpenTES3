# 1115: a player you had just blocked could still open the trade you had asked them for

- **Where:** `server/src/core/trade.ts` (`accept`).
- **What:** you ask somebody to trade, think better of it and block them. For half a minute their Accept still opened the
  trade window on both screens; the same the other way round.
- **How to reproduce:** A asks B to trade, A blocks B, B accepts within 30 s.
- **Who:** anybody. **Severity:** low: nothing is lost without both accepting.
- **Root cause:** the block was asked for at the question only. Party, fellowship and friend invites ask again at the answer.
- **Fix (OT3-2323):** a question between two players with a block is gone; the answer is "that trade request has expired", so the
  block is not announced. A trade that is already open is left alone (a product decision, see 1114).
- **Proof:** `trade.test.ts` ("1115 ...", failing before).
- **Ships with:** the server image. No engine rebake.
