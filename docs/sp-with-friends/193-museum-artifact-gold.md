# 193: selling an artifact to the Mournhold museum is noted as implausible gold

- **Where:** `server/src/core/playerstate.ts` (budgetInventory: inventory_gold signal, gold bucket); retail Tribunal
  dialogue of Torasa Aram (Museum of Artifacts, one topic per artifact).
- **What:** each sale is one dialogue result: `player->RemoveItem "<artifact>" 1` + `player->AddItem "gold_001" N`
  (15 results pay 30,000, 11 more 15,000-27,500). The AddItem is a client-side grant with no server-seen credit, so
  N > 20,000 was noted `inventory_gold` (anomaly, staff list). Two sales inside a minute passed the 40,000 gold
  bucket: the rest was held and the player told (`srv.inventory.held`), paid later.
- **Who:** anyone selling artifacts to the museum (Tribunal). **Severity:** low-medium (observe flag; held gold + tell
  for a run of sales).
- **Root cause:** the server had no content-backed cause for gold paid by dialogue in exchange for an item.
- **Fix (OT3-1686):** `tools/scan-quests.mjs dialogueSales` writes `dialogue-sales.json` (item id -> most gold one
  dialogue result pays for it; 103 items in retail); required in `build-tables.sh` and `verify-images.sh`.
  `core/dialoguesales.ts`: a declared fall of a listed item (not a drop/put/trade: those already left the stored
  copy) explains up to its amount of the gold rise in that declaration or within 30 s, once per item id per
  character per hour (a client that declares the artifact back to sell it again gets the normal budget and flag).
  The explained part is taken as a credit (no signal, not charged to the bucket).
- **Proof:** `server/test/museumsale193.test.ts` (three 30k sales back to back: no inventory_gold, nothing held --
  fails before; resale within the hour and gold with nothing leaving are noted as before; retail scan). Needs a
  peer (tier2) rebuild for the table; no engine rebake.
- **Harness scenario (written, unrun):** `s1601-museum-two-artifacts-unflagged.mjs`: in the Museum of Artifacts, Goldbrand and Chrysamere (give: seam) sold by their result lines on Torasa Aram 20 s apart; +60,000 gold, no `inventory_gold` and no `state.inventory_held` for A. Plan test `server/test/s1601plan.test.ts` (verdicts + Torasa's cell and the dialogue-sales prices).
- **Audited, no defect:** item stacks (no retail AddItem of >= 9,000 of one item; the Dwemer scrap and merchant
  stock are trade/container credits), breadth (no result adds >= 250 new ids), the active-spell magnitude budget
  (retail ids are priced at a nominal 50 per effect, so Icarian Flight's 1000 Jump costs 50; 8 x 50 = 400 per add,
  far under 4,000). Fedris Hler's 15,000 (goblin army) and Bloodmoon's 12,000 stock certificate are under 20,000.
