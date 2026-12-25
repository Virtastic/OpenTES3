# 2058: "Add your Morrowind files" had no way out, and the keyboard was nowhere

- **Where:** the game page, `play/index.html` (`#lkwiz`).
- **What:** an account that has not shown its own copy of the game meets this box when it presses Play. Without the files at
  hand the only way out was the browser's own Back. The keyboard stood on the game's canvas behind the box, and after a try that
  failed it was nowhere again. What the box said (a missing file, a broken line) was not read out by a screen reader.
- **How to reproduce:** press Play with an account without the hosted-files grant and without an upload.
- **Who:** only accounts that must upload. Not an invited one: the server gives those the files. **Severity:** low.
- **Fix (OT3-3144):** a "Back" under the button, there all the time: to the characters, or to the front page without an account.
  The first box to tick has the keyboard, "Try again" after a failed try, and the message is a status.
- **Proof:** `ownupload1715.test.ts` runs the box's own code; seen in Chromium with a stand-in server at 683x633, 1366x633 and
  200 % zoom, and Back ends on the characters' page. The file dialog itself was not driven.
- **Ships with:** the page (engine image). The live build 8093645c has the fault.
