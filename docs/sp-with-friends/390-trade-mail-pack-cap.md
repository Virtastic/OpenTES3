# 390: a trade or a collected letter could lift a pack past the declarable stack cap

- **Where:** `server/src/core/trade.ts` (`Trades.execute`, `Trades.escrowIn`), `server/src/core/economy.ts`.
- **What:** a trade or a mail collect added the received items with no upper bound. A
  PlayerInventory declaration carries at most 100,000,000 gold (1,000,000 of any other record;
  `playerstate.ts` MAX_GOLD / MAX_DECLARED_STACK). Above it, each later declared entry of that record
  is malformed (`inventory_shape` refusal) and the stored count stands for good.
- **Reproduce:** two characters with 60M gold each; one trades 50M to the other (or mails it, and the
  other collects). The receiver's doc holds 110M; gold spent at a merchant afterwards is never
  recorded and returns at the next relog (a gold duplication), with a refusal on every snapshot.
- **Who:** rich characters pooling gold; an exploit path for duplicating spent gold.
- **Severity:** medium.
- **Root cause:** the server moves (trade swap, escrow in) did not apply the bound the declaration path applies.
- **Fix:** `packCap`/`overPackCap` in economy.ts. A swap whose result is over the cap for either side
  ends with `TradeEnd {ok=false, why='too_much:<id>'}` and nothing moved; a collect over it is refused
  (MailResult `failed`) and the letter keeps its items. Exactly the cap still goes through.
- **Proof:** `server/test/tradegoldcap.test.ts` (failed before the fix). Server only: peer (tier2) image
  rebuild, no engine rebake. OT3-1748.
