# 776: a reset or a change of party in the next cell showed everybody a quest hides where you stand

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`MP_CellSnapshotReplace`).
- **What:** when the server replaces a player's whole view of a cell, the client switches on whatever that view does not list as hidden.
  It did so in the cell the player stands in, whichever cell the view was about. Outdoors the server sends it for the neighbouring cells
  too: a cell reset, a party joined or left whose stories differ in many places, or in which somebody is dead there. NPCs and objects a
  quest hides for this character then stood in front of them, and what the neighbouring cell should have shown again stayed away.
- **How to reproduce:** stand in Seyda Neen beside somebody your quest has hidden; join a leader in whose story somebody lies dead one cell on.
- **Who:** outdoors, with parties; at a reset everybody. **Severity:** medium. It lasted until the cell was loaded again.
- **Fix:** the client walks the cell the view is about.
- **Proof:** Lua runner, 3 checks "finding 776"; two of them failed before the fix. Engine rebake. Not run in a browser.
