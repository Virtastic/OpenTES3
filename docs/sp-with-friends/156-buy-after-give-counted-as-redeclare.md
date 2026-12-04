# 156: an honest buy of an id given, dropped or put away within the hour was a redeclare

- **Where:** `server/src/core/playerstate.ts` budgetInventory, `server/src/core/departures.ts`, `server/src/core/economy.ts`, `server/src/core/worldstate.ts` (merchant purse op).
- **What:** a trade give, a drop or a put is a departure for an hour (OT3-513). The next gain of that id with no server-seen source was counted as a redeclare, and a barter buy is not server-seen. So 20 iron arrows handed to a friend, then 20 bought at the smith, or bread put in a chest, then bread bought, logged `item.redeclared` (basis `gold_fell`). Under `[economy] redeclareCheck = "enforce"` the buy was refused and the account staff-flagged.
- **Repro:** A trades B 20 `iron arrow`. Within the hour A buys 20 iron arrows from a smith.
- **Who:** anyone who shares supplies with friends and then restocks. Observe today (evidence pollution for the OT3-421 enforce decision); refusal plus a flag under enforce.
- **Severity:** medium.
- **Root cause:** the purchase was half server-seen (the merchant's purse rose by what the pack paid, worldstate purse op paired with BarterDone, OT3-539), but that only fed a wildcard item-source credit, never the redeclare judgment.
- **Fix (OT3-1627):** the purse rise feeds a per-player pool (`notePursePaid`, 30 s). budgetInventory takes off the redeclare judgment the units that gold buys (`spendPursePaid`), each priced at least 0.25 of the record's base value (vanilla getBarterOffer: 100 Mercantile, Personality, Luck and full disposition pay about 0.42). The units still go through the inventory budget. An id with no known value gets no exemption. Known limit: a heavily fortified Mercantile buying below 0.25x value is still counted.
- **Proof:** `server/test/buybackredeclare.test.ts` 3/0 (2 fail on the old code), neighbours (inventory budget, redeclare, departures, trade credit, merchant) 63/0/1 skipped, tsc clean. Server only.
