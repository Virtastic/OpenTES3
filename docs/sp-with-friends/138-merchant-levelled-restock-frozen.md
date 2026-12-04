# 138: a merchant's levelled restock is frozen at the first opener's roll (OT3-1608)

- **Where:** `server/src/core/worldstate.ts` (the 24h merchant restock, `restockFixedStock`, `noteStockShort`), `server/tools/scan-quests.mjs` (`organicLoot`).
- **What:** 47 retail merchants restock from levelled lists (a negative count on a LEVI entry in the NPC_/CREA record). Examples: the publicans' `random_food`, Tanar Llervi's and Llether Vari's `random_scroll_all`, the smiths' `random_iron_weapon`/`random_steel_weapon`/`random_imp_armor`, and Ababael Timsar-Dadisun's `l_m_potion`. The client's `restocking` claim names the LEVI id, and OT3-126 keeps only ids that match a concrete stack, so the entry was dropped. Its rolled items fell under OT3-640's fixed stock instead, so the SAME item came back 72 game hours after it was sold.
- **Effect:** Vanilla re-rolls the sold units at each restock, at the player's level (`ContainerStore::restock`: |count| minus the units still held). Here the stock stayed whatever the first opener's client rolled at that character's level, for every player, for the life of the world. A level-30 character browsing the Imperial smith saw the level-1 roll, and the food or scroll a merchant sold never varied.
- **Who:** anyone shopping. **Severity:** low.
- **Fix (pass 69, OT3-1608):**
  - The scanner adds `restock` (actor id: restocking levelled entries) and `restockRefs` (the placed refs) to `organic-loot.json`, with the lists they reach.
  - At a merchant's first open, `seedLevStock` notes which first-seen units each entry spawned (`levStock` on the row).
  - At the 24h restock, `restockLevelled` keeps the held units, rolls |count| minus those afresh at the opener's level, and moves `origin` along so OT3-367's sold-in expiry keeps the new roll.
  - OT3-640's fixed-stock timer skips the levelled units.
  - Rows seeded before the fix (no `levStock`) keep the old behaviour.
- **Tests:** `test/merchant-lev-restock.test.ts` (5, the retail one with the masters). The fixed-stock case fails on the old code.
- **Not a gap (pass 69 hunt):**
  - Retail places no levelled item on the ground: there are 0 placed LEVI refs.
  - Every Respawn-flagged container that reaches a LEVI is a plant (finding 137).
  - Non-respawning chests and NPC corpses roll once, and every friend sees that one roll in their own copy, as one single-player game would.
  - Levelled creature respawns are covered by OT3-663/664.
- Needs the peer image (tables + server) rebuilt; no engine rebake.
