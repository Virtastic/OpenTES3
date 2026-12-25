# 1545: after every file had been uploaded, "No Morrowind files found"

- **Where:** `play/index.html`, `mountLockerMorrowind`: `done()` of the upload wizard, and the check before it. Page only.
- **What:** two questions that finding [1717](1717-no-answer-was-taken-for-a-no.md) left, where no answer was still a no:
  1. When the last file has arrived the page asks for the list of files. No answer, or a refusal: an empty list, and the player who has just sent 80 MB reads
     "No Morrowind files found. Choose the folder named Data Files". (A reload helps: the files are there.)
  2. "Which files are needed, and are they proven?" without an answer, with an earlier upload in the library: nothing seemed to be missing, so the page
     went on to the server's copy. A player who had not proven the files is refused there and reads "Your session has ended".
- **Who:** 1: a player who proves ownership by upload, if the line or the server fails in that second. 2: one whose library holds files that are not proven, while
  the server does not answer for a minute. **Severity:** medium, rare. The live build has both.
- **Fix (OT3-2941):** 1: the server took each file by name, and that list stands. 2: "Could not check your game files … reload to try again", as for an empty library.
- **Proof:** `ownupload1715.test.ts`: both failed before. The wizard's own code against a stand-in server, not played.
- **Read and in order:** the rest of the wizard (picking a folder, a wrong folder, refused files, too many tries, continuing without the expansions), and `play/l10n.js`
  (745 texts in English; French and German are empty and fall back to English).
