# 2160: "yours is the English copy; this server accepts the English copy"

- **Where:** `server/src/core/editions.ts` (`expectedEditionText`), `server/src/data/locker.ts` (`recordUploaded`), `play/index.html` (`runWizard`).
- **What:** three refusals of a game file with words that do not help:
  1. A file changed without a change in size (a mod tool, an unofficial patch, a damaged copy) is named by its size alone: "yours is the English Game of the Year
     (1.6.1820) copy (79837557 bytes); this server accepts English Game of the Year (1.6.1820), 79837557 bytes".
  2. "Choose the Data Files folder of an unchanged copy": how one gets the original files back was not said.
  3. A file that had arrived but could not be read back by the server was "not a file the server knows ... it could not be read". The fault is the server's.
- **How to reproduce:** 1. change one byte of Bloodmoon.esm. 3. the stored upload is gone when it is confirmed.
- **Who:** accounts without an invite; 1 mostly people with mods. **Severity:** medium. The live build 8093645c has all three.
- **Fix (OT3-3258, server and page):** 1: it says that the size is right and something in the file was changed. 2: Steam's "Verify integrity of game files" and GOG
  Galaxy's "Verify / Repair" are named. 3: a reason of its own, `incomplete`, which the page treats as an upload that broke off. A file over 128 MB is
  called bigger than any edition.
- **Which files are still refused:** the first discs without the last patch, and Spanish, Italian, Polish, Russian and Czech copies: nobody here has their
  checksums (docs/DATA-RELEASE.md). The box says beforehand which copies count.
- **Proof:** `server/test/locker-esm.test.ts` (1, 3) and `ownupload1715.test.ts` (2, 3), red before. Not run with real files.
