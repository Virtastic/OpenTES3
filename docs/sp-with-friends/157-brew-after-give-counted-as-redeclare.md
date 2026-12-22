# 157: an honest re-brew of a potion id given away within the hour was a redeclare

- **Where:** `server/src/core/playerstate.ts` budgetInventory, `server/src/core/economy.ts` (noteBrewFell/spendBrewFell), `server/src/core/itemsource.ts` clientCredit (kind filter), `server/src/server.ts` (itemEffects from the content table).
- **What:** OpenMW's alchemy reuses an existing potion record when one matches, so a brewer who hands three potions to a friend and brews three more from the same recipe gains a departed id (OT3-513). It was counted as `item.redeclared` (basis `client_credit`); under `redeclareCheck = "enforce"` the brew was refused and the account staff-flagged.
- **Repro:** A brews a potion, trades it to B, then brews the same potion again within the hour.
- **Who:** alchemists who share potions with friends. Observe today (evidence pollution for OT3-421); refusal plus a flag under enforce.
- **Severity:** medium.
- **Root cause:** the client's brew report (ItemGain why=alchemy) is a label only, and the ingredients leaving the pack, which the server does see, fed nothing.
- **Fix (OT3-1628):** each declaration's falls of content items with magic effects (ingredients) go to a per-player pool (30 s). A gain of a departed id the client reported as a brew is explained up to the second largest pooled fall (a brew takes one of each of at least two ingredients), never counting the potion's own fall; each unit spends one of every pooled entry. The units still go through the inventory budget. Known limit: if the brew report arrives after the declaration, the gain is counted as before.
- **Proof:** `server/test/brewredeclare.test.ts` 3/0 (fails on the old code), neighbours (redeclare, departures, item sources, economy, playerstate) 60/0, tsc clean. Server only.
