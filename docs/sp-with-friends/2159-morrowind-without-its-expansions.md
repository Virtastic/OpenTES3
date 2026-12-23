# 2159: an owner of Morrowind without its expansions was told to pick the folder they had just picked

- **Where:** `play/index.html`, `runWizard`.
- **What:** the online world needs Morrowind, Tribunal and Bloodmoon. Whoever has only the first (the disc of 2002, or an installation with a part left out) picks
  the right folder and reads "That folder is missing: Tribunal.esm, Bloodmoon.esm. Pick the folder that holds Morrowind.esm (usually "Data Files")". That is
  the folder they picked, so they look for another one that does not exist.
- **How to reproduce:** a Data Files folder with Morrowind.esm alone.
- **Who:** accounts without an invite that own only the first game. **Severity:** medium. The live build 8093645c has it.
- **Fix (OT3-3257, page):** if Morrowind.esm is in the folder picked, it says so, which expansion is not, that this server needs it, and that the Game of the Year edition has both.
- **Proof:** `server/test/gamefiles2158.test.ts`, both kinds of browser (red before).
