# 244: a long map note was cut in the middle of a character

- **Where:** `openmw/files/data/scripts/mp/identity.lua` `identity.mapNoteList` (OT3-469 map notes kept in the record).
- **What:** each note was cut to 256 with `string.sub`, a byte count. A note over 256 bytes in
  Cyrillic, Greek, Polish, French accents and so on could end in half a UTF-8 character. The
  server's decode (`proto/lser.ts`, `toString('utf8')`) stored a U+FFFD there, and every relog
  showed the note ending in a broken character.
- **Reproduce:** write a map note of 200 Cyrillic letters, or 255 ASCII characters then "Д"; relog.
- **Who:** any player writing long map notes outside ASCII. Single player and with friends alike.
- **Severity:** low.
- **Root cause:** byte truncation without a character boundary.
- **Fix:** `identity.utf8Cut` backs the cut off to the start of a character. Lua runner test
  (finding 244, fails before). Client Lua: engine rebake. OT3-1716.
