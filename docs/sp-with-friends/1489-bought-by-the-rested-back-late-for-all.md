# 1489: what somebody who has rested buys from a trader comes back to the shelf late for everybody

- **Where:** server `src/core/worldstate.ts` (the sale's stamp, `noteStockShort`).
- **What happened:** a trader's ordinary goods (a dagger, a cuirass; not those he restocks each day) come back three game days after they were
  sold. When the buyer had slept, travelled or trained before, they came back later, for every player.
- **Cause:** the shelf is everybody's and is judged on the world's clock, but the hour of the sale was written down on the buyer's own clock,
  which is ahead by all the hours they have ever rested. An hour that has not come yet is taken for a broken stamp, and the three days begin
  again at the next visit; one that came meanwhile keeps the goods away for the hours that were rested.
- **Who:** everybody who shops; nearly every character has rested. **Severity:** low: the goods are late by up to three game days (2.4 real
  hours) after the next visit, never gone. No quest hangs on a trader's shelf ([1960](1960-a-traders-shelf-is-empty-after-a-stranger.md)).
- **Fix (OT3-3308):** the sale is stamped with the world's hour. The purse and a picked plant stay on the character's own clock: those are
  each character's own.
- **Proof:** `server/test/merchant-fixedstock.test.ts`, the last case (30 and 720 hours rested), red before. Real server, not played.
- **Ships with:** a peer image build (server only). The live build has the same line.
