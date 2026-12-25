# 1384: a quest line's reward was lost on a dropped link when the player had just put away or traded the same thing

- **Where:** `reconcile.lua` (`withStoredPack`), `global.lua` (`restoreTick`), `server/src/core/playerstate.ts` (`handleItemAcquired`).
- **What the player notices:** they put some gold in a chest, or trade a ring to a friend, and talk to somebody, who gives them 200 gold or
  another such ring. The connection stalls in that moment. After the reconnect, or a reload of the page, the quest step is
  there and the reward is not. Nobody gives it again.
- **Who:** everybody on a bad connection. **Severity:** medium (a quest item can go this way), rare. Not looked for in the live log.
- **Root cause:** an id the server moved itself since the last pack it was told (`invSrv`) takes the record's count at every return. That is
  right for the trade, and wrong for what a line gave after it, which the server had not heard of. Three places did it: the
  page that dropped was set back to the record; the reloaded page left its stored report out ([1416](1416-reloaded-page-added-the-reward-twice.md));
  the server ignored the report when it came. The first and the last are older than 1381 and 1416.
- **Fix (OT3-2639):** a report of what a script gave is marked already (1159). Both kinds of return count it on top of the record, less what
  the record lists as counted (`gives`, [1381](1381-given-into-a-dead-line.md)), and the server takes it. With the exact number the page
  no longer skips an id as a whole.
- **Proof:** `countedonce1384.test.ts` on the wire: a ring and gold just put in a chest, the same given by a line, and the server hears none,
  one, two or all of the stage and the two reports; the line drops, or the server is killed; two returns, then the page closes before its
  pack: each once (with a dropped line, three of the four failed before; the killed server was tested only with the fix). Lua runner, "finding 1384". Not played.
- **Left:** gold or an item that came in any other way (a sale, the ground) in the two seconds after such a move and was not heard.
- **Needs:** an engine rebake and a server rebuild.
