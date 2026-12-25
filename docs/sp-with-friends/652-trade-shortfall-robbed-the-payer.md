# 652: A trade's shortfall report cost the honest side its payment

- **Where:** `server/src/core/trade.ts` (`applied`, `reclaim`, `swap`, `lockedFor`).
- **What:** after a swap each engine answers what it could not remove (a potion drunk in the last
  moment). Finding 392 took those copies back from the receiver, so they are not doubled. It believed
  the report without a time limit, and the giver kept what the receiver had paid.
- **Who is affected:** anyone who trades with a modified client. For honest players: whoever paid for
  three potions and got two, because one was drunk during the trade, had paid for three.
- **Severity:** high (loss of any traded item or gold).
- **Fix:** a swap that was paid for is undone: each side has its own again, less what was used up, and
  both see the words a trade that fell through already uses. A gift's shortfall still comes off the
  receiver. A report counts once, and for 20 seconds at most. What a swap handed over can not be
  dropped, sold, stored, mailed or traded on until both engines answered (normally one round trip,
  20 seconds at most), so the payment is still there to give back.
- **Side effect:** if the other player's game hangs right after a trade, the goods stay in the pack for
  up to 20 seconds. They can be used and worn meanwhile.
- **Proof:** In a browser: s2033, passed on `65b8c54f`, 24 December, 11:42 UTC. `server/test/tradeshort652.test.ts` (7 tests; 5 of the first 6 failed before the fix), and
  the 1000 random trades of `trade-integrity.test.ts` pass. Two older tests now answer a swap with its id,
  as the client does.
- **Needs:** server rebuild only. OT3-1915.
