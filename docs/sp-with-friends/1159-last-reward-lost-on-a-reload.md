# 1159: a reload on a dead connection kept the quest stage and lost the reward the line had just given

- **Where:** `openmw/files/data/scripts/mp/outbox.lua` (what outlives the page), `objects.lua` (`ItemGain`), `reconcile.lua`
  (`withStoredPack`), `global.lua` (`mpItemAcquiredOut`, `restoreTick`).
- **What:** finding 405 keeps what the server has not confirmed in the browser's storage and lists "item gains" among it.
  What it stored was `ItemGain`, which only says where an item came from. The credit is `PlayerItemAcquired`, and that was
  not stored; finding 1157 did not put the item into the new page's pack either.
- **What the player notices:** the game hangs on a dead connection, they finish a line, close or reload the page. The quest
  is at its new stage and the thing the line handed over is gone: Caius's package, a key, gold, a unique reward. The stage
  is written once, so nobody gives it again. The other half: an item handed in with that line was back in the pack.
- **Reproduce:** Lua runner, "finding 1159". In the game: cut the network, take a quest reward, reload within the 12 s
  before the client notices.
- **Who:** anyone whose link dies during a conversation and who reloads, alone or in a party. Severity: high for the one it
  hits (some rewards are needed later), rare.
- **Fix:** the credit of an item a script gave carries `script = true` and is stored. `ItemGain` names what the script took as
  well (`took`). The restore of a new page adds the first and subtracts the second, once; the server counts the replayed
  credit as always (its number keeps it from counting twice).
- **Not stored, on purpose:** what came out of a chest, off the ground or from a merchant. The source never heard of the take
  and still has the item, so storing it would make two.
- **Left:** a page closed within a quarter of a second of the line, before the pack was looked at, still loses the item.
- **Left, second:** the reloaded page is right, but does not declare its pack: the restore marks it as declared with the line's
  gives and takes already in it (`identity.lua`, `last.inventory` in `applyPhase2`). Until the pack next changes, the reward is
  in the server's list of reported gains (written with the character, finding 557, before the page's copy is let go) and what
  the line took is still in the record. The reward is not lost by a second closed page; what was handed in comes back.
  Seen in s2036 on 65b8c54f (24 December): 0 belts and 5 shirts in the record while the page stayed in the world, belt and 5 shirts
  at the next join, right 11 s later when a robe left the pack. The mend is in the client's Lua, for January.
- **Proof:** Lua runner: 9 checks failed before, 5559 pass after. Engine rebake. In a browser: s2036 on 65b8c54f, the page right after the
  reload, the server's record not (above), so its check 1159 is red, twice (06:09 and 11:11 UTC). OT3-2292.
