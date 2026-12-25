# 399: the first brew of a new potion was logged as an unexplained item

- **Where:** `server/src/core/m7.ts` (RecordCreateAck), `server/src/core/itemsource.ts`.
- **What:** live log, hotfix 13, 72 h: 8 `item.unexplained_increase`, all `mp_potion_*`, brewed in a
  mages guild by 2 characters. The credit ring showed alchemy credits for other ids, or the same id
  with every credit already spent.
- **Reproduce:** brew a potion whose effects no record has yet. The pack's +1 of `mp_potion_<n>` has
  no credit.
- **Who:** every alchemist and enchanter. **Severity:** low (observe only, nothing refused; noise in
  the admin tally that hides real duplication).
- **Root cause:** the engine makes the first brew under its local record id. The ItemGain
  (`why=alchemy`, objects.lua) names that id, which no content defines, so `handleItemGain` drops it.
  The ack names the server id, and `PlayerItemAcquired` credits only `pendingAcquired`, never the
  attributor.
- **Fix (OT3-1795):** both ack paths (a new record and a deduped one) credit the creator with
  `minted` x `MINT_CREDIT_N` (8) of the acked id. It is a client credit, classification only, and
  expires after `CREDIT_BACK_MS`.
- **Proof:** `itemsource.test.ts` "finding 399" (failed first). Needs a server image rebuild.
