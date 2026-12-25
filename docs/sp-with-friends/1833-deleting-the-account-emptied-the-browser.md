# 1833: deleting the online account emptied the browser's storage for everybody

- **Where:** `play/launcher.html`, "Delete my account".
- **What:** it cleared everything the site keeps in `localStorage`. Gone with the account: which mods each single-player save
  was made with, the choices of this computer (chat, revive, touch, graphics that failed here), and what another
  account's character had not yet told the server when its tab was closed (finding 405). Not gone: what the game had left
  in the tab. The saves and mods themselves are kept elsewhere and were never touched.
- **How to reproduce:** play single player with a mod and save; sign in online, "Delete my account"; the save list no longer
  knows the save's mods.
- **Who:** somebody who deletes the online account and plays on alone, or shares the computer. **Severity:** medium (rare).
- **Fix (OT3-2964):** what is this account's goes: its characters' unsent progress and seen help, its half-made character,
  and all of finding 1832's list. Deleting one character takes that character's. The rest stays.
- **Proof:** `wayin1711.test.ts`. Not run in a browser.
- **Ships with:** the page (engine image). The live build 8093645c has it.
