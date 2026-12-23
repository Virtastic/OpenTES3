# 2086: single player, "Reload now" in the memory note threw away everything since the last save

- **Where:** `play/index.html` (`omwMemory`, `note`). **Ticket:** OT3-3181.
- **What:** the note says "Save, then reload to free it." and carries a button that reloads at once. Finding [1086](1086-lost-graphics-card-drops-progress.md) made a save for the reload
  after a lost graphics card; this button did not use it.
- **Who:** single players who are refused memory and press the button. Online nothing is lost: the server has the character. **Severity:** medium, rare.
- **Fix (page only; the engine part has been there since 1086):** the button has the engine write "Autosave" first, under that finding's rules, and gives it 1.5 s to reach the
  browser's store. When no save can be made (a conversation or a shop is open, the character is dead) it reloads as before.
- **Left:** an engine that is already dead (the panel "The game ran out of memory") cannot save: the game goes back to the last save, and the panel's "Your saves are safe" is true of
  those only.
- **Proof:** `server/test/clientmemory.test.ts`, failed first. Whether the save itself succeeds with the memory refused is not known; one that fails does not
  touch the older saves (it is written to memory first).
