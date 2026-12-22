# 1301: a take the server refused left its stolen mark on the thief

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`MP_ContainerOpResult`, `MP_ObjectTakeResult`), `identity.lua`;
  the owner of a pickup made with a window open comes from the engine (`hud.cpp`, `puppets.hpp`, `luabindings.cpp`).
- **What the player saw:** two thieves reach for the same ring. One gets it; the other reads "someone got there first" and
  the ring leaves the pack again. Later that player buys such a ring honestly: a guard takes it at the next arrest,
  and the owner says "that is mine" when it is offered for sale.
- **Who:** anybody whose take is refused: a pocket another player emptied, a quest item this character already had, a book or an
  item picked up with the inventory open. **Severity:** medium.
- **Cause:** the engine marks the item as stolen at the moment of the take (`MechanicsManager::itemTaken`). The undo of a refused
  take removed the item and not the mark. The mark is kept per item id, so it falls on the next copy.
- **Fix (OT3-2431):** the undo takes back as many marks of that item and that owner as copies left the pack. The owner is the one the
  engine used: a living person, else the owner or the guild of the container or the loose item. Purchases have no mark and
  are left out.
- **Not changed:** the bounty of a theft that was seen stays; the hand was in the pocket.
- **Limit:** if a take was allowed (no theft) and refused, and the player holds a mark for the same item and owner from
  before, that older mark goes.
- **Proof:** `wasm-build/lua-tests/run.lua`, block "finding 1301" (failed before, passes now); syntax check of the C++ files.
  No scenario has run. Engine rebake.
