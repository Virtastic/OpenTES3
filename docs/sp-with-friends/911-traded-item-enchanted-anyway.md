# 911: an item traded away while the enchanting window held it was enchanted all the same

- **Where:** `openmw/apps/openmw/mwgui/enchantingdialog.cpp`, `merchantrepair.cpp`, `mwmechanics/recharge.cpp`, `alchemy.cpp`.
- **What:** these windows keep a pointer to an item in the pack. In the single-player game nothing leaves the pack while
  one is open. Here a trade can close on the page meanwhile, and a slow server can take back an item whose take it
  refused. `Enchanting::create()` never asked whether the item and the gem were still there: it copied the item,
  removed nothing and handed over the enchanted copy.
- **Result:** the friend has the sword and the player has the same sword, enchanted. The server takes any item a player
  makes. The same with a traded soul gem. A smith was paid for an item that was gone, a gem was used up on one, and one
  potion was brewed with an ingredient that was gone.
- **How to reproduce:** open the enchanting window with a sword and a filled gem in it, ask a friend for a trade on the
  party card, give them the sword, let both confirm, then press Buy.
- **Who:** two friends who want two of anything; by accident only with a slow connection. **Severity:** medium (a way to
  double any item).
- **Fix (OT3-2364):** each window looks at the count first. What has left the pack empties its slot, and the game's own
  message asks for an item or a gem.
- **Proof:** `leftpack911.test.ts`: the rule (`mwmechanics/leftpack.hpp`) is compiled and run against a pack that changes:
  a thing given away, a part of a stack, an empty slot. That the windows ask before they use or take anything is read
  from the sources. The C++ passes the syntax gate. Not played. Engine rebake.
