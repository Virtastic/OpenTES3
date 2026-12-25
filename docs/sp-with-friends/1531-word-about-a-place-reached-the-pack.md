# 1531: word about a place in the world could reach the thing in the pack that was taken from it

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`applyEnabled`, `MP_ObjectDelete`, `MP_ObjectMove`, `MP_ObjectEnabled`,
  the cell state's `hold`).
- **What:** you hold a thing you took from its place in the world. A script switches off, moves or deletes that place's object, or
  you come back to the cell and its state lists it as switched off. The page found your copy in the pack: deleted, carried
  out into the world, or switched off (laid down later, it could not be seen).
- **Why:** the engine's pack keeps the number of the world reference (see 1530). The cell state's `deleted` and `moved` lists
  have passed over carried things since October 2026; the live messages and the `disabled`, `enabled` and `hold` lists did not.
- **How likely:** nobody is known to have been hit. No page sends a delete or a move for a content object today; the server sends
  a move from a quest's fact, and switch-offs are common, but one for a thing already taken is rare.
- **Reproduce:** Lua runner "finding 1531".
- **Who:** whoever carries a found thing whose place a script changes. **Severity:** medium (a thing lost, but rare).
- **Fix (OT3-2782):** word about a content object does nothing when that object is in a pack. A delete by net id still removes
  it: the server says someone else has that thing.
- **Not changed:** the script variables a cell state brings back still reach a carried thing, as before.
- **On the live server (8093645c):** yes, by its source.
- **Proof:** three runner checks, each red without the guard; a control shows the same words still act on what lies in the world.
  Engine rebake (client Lua). No game has run.
