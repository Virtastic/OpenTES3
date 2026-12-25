# 1715: the ownership upload named the wrong reason

- **Where:** `play/index.html` (`runWizard`, "Add your Morrowind files").
- **What:** a player without an invite proves ownership with the three .esm files. Whatever went wrong, the last words were
  "Could not add: ... Make sure they are genuine Morrowind files, then try again."
  1. A file the server does not know (another edition, one changed by a mod tool): the server says which edition it is and
     which ones it takes. That line was shown and overwritten at once by the sentence above.
  2. A line that broke off: called a file that is not genuine. The next try sent all three files again (about 95 MB).
  3. More than a dozen requests in a minute, which the third try reaches: the same words, for a server that asks to wait.
  4. A sign-in that had run out: the same words, for ever. (Whether the server took the first step was not looked at.)
- **How to reproduce:** `[content] serveToInvited` with an account from before the invites, or a server without hosted
  files; then a changed Tribunal.esm, or the network cut during the upload.
- **Who:** accounts that have no invite and prove ownership. On the live server few, since invited players need no upload.
- **Severity:** medium: somebody with the right files is told they are not genuine.
- **Root cause:** each file ended in yes or no, and one sentence stood for every no.
- **Fix (OT3-2863):** the reason is kept and named: the server's own words about the file, a broken upload ("Check your
  internet connection"), too many tries ("Wait a minute"), or the sign-in page for a session that ended. Files that
  arrived are not sent again.
- **Proof:** `ownupload1715.test.ts` runs the page's own wizard (all three failed before). Not run with real files in a browser.
- **Ships with:** the page (engine image, no rebake of the engine). The live build 8093645c has the fault.
