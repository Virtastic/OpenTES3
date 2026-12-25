# 1416: a page reloaded just after a quest line on a dying link had the line's item twice

- **Where:** `openmw/files/data/scripts/mp/reconcile.lua` `R.withStoredPack` (finding 1159), beside `server/src/core/quests.ts`
  `lineItems` (finding 737).
- **What:** two fixes for one gap, each unaware of the other. The stage of the line reached the server, the report of its item
  did not, and the page was reloaded. The server put the item into the record when the session ended (737). The new page then
  added the report it still had stored (1159): two.
- **Who:** whoever reloads in the moment the link drops, just after somebody gave them something. Rare. Not live: neither fix is.
  **Severity:** low (one item too many).
- **Fix:** the record names the items whose count the server set itself (`invSrv`). The page leaves its stored report of such an item
  out, as the server does when that report arrives. Gold is still added: the server owes none for a line.
- **Since 1381 and [1384](1384-put-away-and-given-again.md):** the record lists the line's item with its number (`gives`), and the page takes that
  number off its stored report instead of leaving the whole id out.
- **Proof:** "finding 1416" in `wasm-build/lua-tests/run.lua`, red before. Not played.
- **Needs:** an engine rebake. **Ticket:** OT3-2624.
