# 2059: the upload promised to keep the player's whole game, with music and voices

- **Where:** the game page, `play/index.html` (`#lkwiz`, `#lkhelp`); what happens: `server/src/data/locker.ts` `recordUploaded`.
- **What:** the text was v1's: "Your game data lives in your account", "including music, videos and voices", "your private
  locker", "what we store stays private". The server asks for three .esm files, checks them, deletes them and plays its own copy.
  In a browser whose folder dialog hands over the whole folder (Firefox), the page did read every track and video, one by one,
  and asked the server for each, which refused them all. The words beside a file were "hashing", "authorizing", "verifying".
- **Who:** only accounts that must upload (not invited ones). **Severity:** low; a wrong statement about the player's own files.
- **Fix (OT3-3145):** the text says what is done; only files the server's list names are read and sent; "reading", "sending",
  "checking", "no room left".
- **The terms too (the maintainer, 2026-12-23):** the line above the three boxes and the third box said "stored privately as backup
  copies" and "streamed back to no one but me". They now say what the server does: the files show that one owns the game, and it
  does not keep them.
- **Proof:** `ownupload1715.test.ts` (the texts, and a whole folder handed over: nothing but the three files is sent); the page
  seen in Chromium. Firefox itself was not run.
- **Ships with:** the page (engine image). The live build 8093645c has the fault.
