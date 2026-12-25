# 554: after a dropped connection the player's own enchanted gear came off

- **Where:** client Lua `world.lua` (worldmp.reset, the made-record id maps), `global.lua` (the restore after a join).
- **What:** an item the player made (enchanted, brewed, a spell from a spellmaker) has a private id in the page's engine and a server id. The client forgot which is which each time the link dropped. On the reconnect the server sends every made record again, and the engine, which still had them, built a second copy of each under the same server id. The record that came back then meant the copy, and the pack held the original:
  - worn or wielded made gear: the slot names an item the pack does not hold, so it comes off;
  - quick keys and the selected spell or item: they point at the copy;
  - a made item the server had just moved (a put, a take, a trade in the last two seconds): the copy is granted beside the original, so there are two;
  - the first pack declaration named the made items by the page's private id, and the server stored that. A page closed before the next declaration (about 2 s) lost them for good, since the private id means nothing to the next page.
- **Reproduce:** wear something you enchanted, cut the network for a few seconds, reconnect without reloading. Lua runner, "made items keep their server ids across a reconnect".
- **Who:** anyone with self-made gear, potions or spells whose link drops, or whose server restarts, without a page reload.
- **Severity:** high when it hits (gear off in a fight, a small chance to lose it). Not seen live: 23 records made in 13 days, and no player with a real reconnect.
- **Fix:** the maps stay for the life of the page. The server never reuses a record id, and the engine keeps every record it built. A creation the dead link swallowed is still asked again.
- **Left:** an item made in the last moments before the drop still waits for its new server id after the reconnect, as any new item does.
- **Proof:** five of the new checks failed first (`Generated:0x9` instead of the sword in the pack). That the server stores the private id was checked on the wire. The gear coming off, the quick keys and the double grant are read from the restore code; not played then. In a browser: s1801 passed on `65b8c54f`, 24 December, 11:04 UTC: a worn helmet the player made; the quick keys and the double grant are not in it. Engine rebake (client Lua). OT3-1994.
