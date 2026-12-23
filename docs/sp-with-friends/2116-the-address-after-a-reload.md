# 2116: after a reload the game's address kept more than it should

- **Where:** `play/index.html`, where the page reads what the launcher handed over.
- **What:** the page clears its address when it starts. After a reload, and after the restart that follows the check of a new
  player's files, it did not.
- **Who:** everyone online. **Severity:** high.
- **Fix (OT3-3225, page only):** the address is cleared at every online start. A reload still comes back to the same world and
  character.
- **With it:** s241, s243 and s432 looked at the address to know that the page had restarted on the server's files. They look at
  what the page read as well now, and work with an older page too.
- **Proof:** `server/test/address2116.test.ts`: the page's own start and reload, one after another. Not played.
