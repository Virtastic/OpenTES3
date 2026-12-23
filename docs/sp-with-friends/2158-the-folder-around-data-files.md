# 2158: "Nothing this server needs is in that folder", one folder above the game; and an old copy taken for the game

- **Where:** `play/index.html`, `runWizard` ("Add your Morrowind files", the ownership check of the online game).
- **What:** the two kinds of browser look differently, and both are wrong:
  1. Chrome and Edge looked for the three files only in the very folder picked. The folder Steam opens with "Browse local files" is the one around
     Data Files, and it was answered with "Nothing this server needs is in that folder". Single player takes that folder since finding
     [1085](1085-own-data-files-not-found.md).
  2. Firefox hands over the whole folder, and the last file of a name won: `zz/Morrowind.esm`, an old copy or one from a mod, was sent in place of the
     game's own, and the player read that their game is not one the server knows.
- **How to reproduce:** 1. pick the folder Morrowind. 2. in Firefox pick a Data Files with an older Morrowind.esm in a folder inside it.
- **Who:** whoever must show their own copy: accounts without an invite. **Severity:** medium. The live build 8093645c has both.
- **Fix (OT3-3256, page):** one rule for both: the folder that holds most of the three files, then the highest, then the one called Data Files; up to three
  folders down in Chrome and Edge, any depth in Firefox, which hands over the whole list. Only names are read on the way, and the box says "Reading your
  folder…" while it looks (the words Firefox had already). Capitals in a file's name do not matter.
- **Proof:** `server/test/gamefiles2158.test.ts` runs the page's own wizard with both kinds of browser (red before). Not seen in a real file dialog.
