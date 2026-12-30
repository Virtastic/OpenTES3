# 2593: a Propylon index sold to a trader was gone for good

- **Where:** `server/tools/quest-items.mjs` (`soldKept`).
- **Seen:** not in a run; found by reading which things there is one of for each character (OT3-3542).
- **What:** a shop clears out what players sold in after one to two game days, 48 to 96 minutes. Finding [1163](1163-sold-quest-item-thrown-away.md) made it keep what a quest asks for. The pylons ask for their ten indices in scripts that write no journal, so the list did not have them. Each character finds each index once.
- **In the original** the trader keeps it for good: it can always be bought back.
- **How to reproduce:** sell an index (500 gold), come back three game days later.
- **Who:** everybody, alone too. **Severity:** medium: no quest stops, but that Propylon chamber is out of reach by pylon for good.
- **Live and Christmas:** both lose it (read). The build of 2026-12-09 clears out every quest item sold as well (1163).
- **Fix:** the list also takes what a script other than the thing's own asks for, where there are at most twelve in the world and no levelled list has it.
- **As before:** another player can buy it first, and one already cleared out stays lost; staff can give another.
- **Proof:** `server/test/soldkept1163.test.ts`: the rule, and the ten indices in the retail files. Not run, not played.
- **Needs:** a server image with new tables. No engine bake.
