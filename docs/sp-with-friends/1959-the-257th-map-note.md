# 1959: the 257th note on the map was gone at the next login

- **Where:** `openmw/files/data/scripts/mp/identity.lua` `mapNoteList`; `server/src/core/playerstate.ts` `handleMapNotes`.
- **What the player notices:** whoever writes a note at every cave, shrine and door has more than 256 of them some day. The new ones stood on the map until the page was loaded anew.
  Then they were on none, and nothing had said so.
- **Who:** players who keep a map, long games. **Severity:** low.
- **Root cause:** the page put the first 256 notes into the list for the server and left out the rest. The list is one message, and one over 256 KB drops the connection, so there has to be a limit.
- **Fix:** 768 notes. The first 256 have their 256 bytes each as before; the text of the others comes out of the 32 KB that long notes share
  (finding 628), about 60 letters each if all 768 are used. The longest list the page can make stays under the limit of a message.
- **What it costs, from about 700 notes on:** the page goes through the whole list once a second to see whether it changed, three times the work it was with 256.
  And every change sends the whole list, about 100 KB with 768 ordinary notes: whoever changes or deletes a note every second for about ten seconds goes over the
  server's limit in bytes, and the line is cut (reckoned from 64 KB a second and 256 KB at once, not tried).
- **Page and server belong together:** the old server refuses a list of more than 256 and keeps the last one it took; the old page never sends more.
- **Proof:** Lua runner "finding 1959": 700 notes, 256 of them sent without the fix, all with it; the longest list measured. `server/test/wirecoverage.test.ts` "finding 1959": 700 notes are stored, 769 refused. **Not played.**
- **Status:** fixed (OT3-3390). Engine rebake (client Lua) and server rebuild. The live build (8093645c) has the fault.
