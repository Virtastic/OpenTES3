# 593: every login as a werewolf left one more unseen hide in the pack

- **Where:** `MechanicsManager::setWerewolf` (engine); `server/src/core/itemsource.ts`.
- **What:** the engine dresses a werewolf in a hidden robe (`werewolfrobe`, weight 1) and takes it off at dawn.
  Each login while in wolf form left one more of them in the pack for good. The inventory window never shows
  it (`Class::showsInInventory`), so it could not be dropped or sold, only carried.
- **Who:** a player werewolf who logs in during the night. **Severity:** low (one weight unit each time).
- **Reproduce:** become the wolf, reload the page, wait for the day, read the stored inventory.
- **Root cause:** the stored pack holds the hide worn that night. The login restores it, then changes the body,
  which adds a second one. The change back removes one. A save game does not do this: it stores the form and
  never runs the change again.
- **Fix (OT3-1967):** the change wears a hide the pack already holds and adds one only when there is none. The
  change back removes every hide, so what has piled up goes at the next dawn. Also, the server's observe-only
  tally of where items come from counted the hide of every night as an item from nowhere; it is now the form's.
- **Proof:** by reading, plus a source check in the Lua runner (it fails on the old code);
  `server/test/itemsource.test.ts` for the tally (failed first). Not seen in a running game. Needs an engine rebake, a peer rebuild (avatars change through
  the same code) and a server rebuild. No scenario written.
