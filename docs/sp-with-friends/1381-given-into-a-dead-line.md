# 1381: what a friend's step gave into a dead line was lost at the reconnect, or undid what the player bought and sold

- **Where:** `server/src/core/owedgives.ts`, `stageraises.ts`, `net/connection.ts` (the leave, the Welcome), `persist/playerstore.ts`;
  `global.lua` (`restoreTick`), `reconcile.lua` (`lateGives`, `withStoredPack`), `identity.lua` (`lateRaises`), `admin.lua`.
- **What the player notices:** their connection stalls. The game goes on for about 12 s before it notices, and they sell a sword for 800 or
  pay a trainer 300. In those seconds a friend beside them does a quest step, and the server sends 40 gold for the help. After
  the reconnect the 800 are gone, or the 300 are back in the purse although the skill was learned.
- **The same with a skill point** (six stages): the friend's Mercantile point was written over by the page's own numbers. The last
  open line of that kind in 739.
- **Who:** friends in a party on a bad connection. **Severity:** high for the one it hits, uncommon. Not looked for in the live log.
- **Root cause:** what the server had given and nobody had confirmed was folded into the record, and the item was marked as "the
  server's count is right" (`invSrv`), both ways. That is right for a trade. For gold it throws away everything since. The
  page's own report of what it had sold was then ignored as a repeat, too.
- **Fix (OT3-2615):** every gift and every raise has a name. The record lists those that no declaration has shown yet. The page that
  comes back with its own pack and sheet adds the ones it has not had, once; a new page takes the record, which counts them. What the
  page reports of a listed gift is taken as heard already. The list also stands after a killed server (1161).
- **Found on the way:** a page reloaded on a dead line could have the item of its last quest line twice, once from the
  record (737) and once from what the closed page had left in the browser (1159). The record now says which it counts.
- **Proof:** `deadline1381.test.ts` on the wire (three tests; all three failed on the code before). `partyroute.ts` now has a third friend on
  a line that dies at every step, in four ways, who buys and sells meanwhile (`firsthours.test.ts`, `vivecerrands.test.ts`): each
  item, each point and every coin once. Lua runner, "finding 1381"
  (seven of its checks fail on the Lua before). Not played.
- **Left:** an item or gold that a trade or a chest moved in the last two seconds before the line died still takes the
  record's count both ways, except for what a quest line gave ([1384](1384-put-away-and-given-again.md)).
- **Needs:** an engine rebake and a server rebuild, **together**: the new server with an old engine would not add what was
  given into a dead line at all (the old engine does not read the list). A rollback of both is safe.
