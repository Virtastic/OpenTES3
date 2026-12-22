# 628: a map note longer than 256 characters lost its end at the next login

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`mapNoteList`), `server/src/core/playerstate.ts`
  (`handleMapNotes`).
- **What:** the note box on the world map takes text of any length and shows it whole for the session. Only 256 bytes of
  each note went into the character's record, about 128 letters in Cyrillic or Greek, so the rest was gone at the next
  login without a word.
- **How to reproduce:** write directions of 400 characters into a map note, reload the page, open the note.
- **Who:** anyone who writes long notes, alone or in a party. **Severity:** low.
- **Fix (OT3-2270):** a note keeps 1024 bytes. The whole list goes out in one message whenever a note changes, and a
  message over 256 KB drops the connection, so all notes together keep at most 32 KB beyond the first 256 bytes of
  each (42 notes of full length). Notes past that keep 256 bytes as before. The server refuses a list over the same limits.
- **Left:** a note over 1024 bytes is still cut, and only 256 notes are kept. What was cut before this fix is lost.
- **Proof:** Lua runner "finding 628" and `server/test/wirecoverage.test.ts` "finding 628" (the server test failed
  first). **Not proved:** not played.
- **Needs:** an engine rebake and a server rebuild, shipped together: an older server refuses a list with a longer note.
