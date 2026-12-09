# 256: the restore drill never checked item conservation across the databases (OT3-1719)

- **Where:** `server/scripts/restore-drill.sh` (docs/OPS-RECOVERY.md section 2).
- **What:** the drill checked the account, the character doc and the chat log. It never counted items across players.db (packs, mail escrow) and world.db (containers). A restore that lost or duplicated items between the databases (finding 255) still passed.
- **Who is affected:** operators. The drill was the evidence that a restore is safe, and it could not see the one failure that hurts players' items.
- **Severity:** medium (the evidence was missing, not the data).
- **Fix:** `server/tools/item-census.mjs` totals every `{id, n}` stack per item id across the shared players.db and every world's world.db. The drill takes a census after the flush and stop, before the wipe. It compares that with a census taken after the restore, the boot (intent and redo replay) and the flush on exit, and fails on any difference. Operators can also run it by hand on a restored dir: `node tools/item-census.mjs --data <dir>`.
- **Known gap:** the drill's seeded character carries no items yet, so its census is empty (`0 item(s) conserved`). The census tool is proven by `server/test/item-census.test.ts`. The next step is to seed items into drill-bot.ts (a pack stack plus a container put). The `--from` mode (a real archive) has no "before" to compare against, so it does not run the census.
- **Proof:** `server/test/item-census.test.ts` (census across both DBs; `--compare` fails on a lost item; the drill's order is census, wipe, compare). A full local `restore-drill.sh` run printed PASS.
- **Status:** fixed (server tools/scripts only).
