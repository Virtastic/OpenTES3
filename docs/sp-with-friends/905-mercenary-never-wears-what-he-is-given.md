# 905: armour given to the mercenary was carried, never worn

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`applyContainerDelta`),
  `openmw/files/data/scripts/mp/variants.lua` (`copyState`), `openmw/files/data/scripts/mp/actors.lua`
  (`ActorEquip`), `openmw/apps/openmw/mwmp/luabindings.cpp` (`mp.dressActor`).
- **What:** Calvus Horatius (Tribunal) is the one NPC of the retail game with a companion share window. In the
  original he puts on the best armour and clothes he is given, and puts on something else when the piece he
  wears is taken back.
- **Result:** only the giver's own screen dressed him. On the sim peer, whose body fights and takes the blows,
  he kept what he came with and carried the new cuirass in his bag. Friends saw him in the old gear, and so did
  the giver after a relog. When a player took back the piece he wore, he stood without one there.
- **How to reproduce:** hire Calvus in Mournhold, give him a better cuirass, look at him from a second
  player's screen, or relog.
- **Who:** anyone who hires him, alone or with friends. **Severity:** medium (what the player paid for has no
  effect in a fight).
- **Root cause:** the engine's own rule sits in `InventoryStore::add` and `remove`. The Lua calls that apply a
  player's change on another engine (`moveInto`, `remove`) switch it off, and nothing dresses an NPC later. A
  copy that was stood up again with his own pack (finding 740) was dressed after the original NPC.
- **Fix (OT3-2264):** the sim peer asks the engine to dress him (`mp.dressActor`, the same `autoEquip`) after such
  a change and when it stands up a copy with its own pack. Everybody else follows its equipment report.
- **Found with it:** that report named a piece by the simulator's own record id. For a player-made piece (an
  enchanted cuirass or sword) that id means nothing on another engine, so the slot stayed empty there. It
  now carries the server's id, as items do everywhere else.
- **Left as it is:** merchants. In the original they put on better armour that is sold to them, and then it is
  not for sale. Here only the seller's screen shows that; the item stays for sale to everybody else.
- **Proof:** Lua runner, eight checks seen failing before. The C++ binding passes the syntax gate (g++ and
  clang); it has not run in an engine. Not played. Needs a peer rebuild and an engine rebake (both, together: the id
  in the report changed).
