# 1564: after a crash of the server the first friend back went on alone, and took the lead

- **Where:** `server/src/server.ts` (the start), `server/src/persist/playerstore.ts` (`lastHere`).
- **What the players notice.** The same as in [1562](1562-the-first-one-back-went-on-alone.md) and [1563](1563-the-lead-went-to-whoever-loaded-first.md): a step the first friend back takes is missed by the others, who are then behind for
  the rest of the quest, and a leader whose page needs more than two minutes has lost the lead.
- **Why.** Whom to wait for is read from the file a server writes last of all when it stops in order. A crash writes none, and neither does a stop that takes longer than the 20 seconds the gateway gives the world.
- **Who:** every party in the middle of a quest at a crash, and on the evening of the release if the old server is slow to stop. **Severity:** medium (a crash is rare; the loss is that of 1562).
- **Fix (OT3-3146, server):** without a list in the file, the records say it. Every write of a character stamps the place they stand in with the time; the live build 8093645c does so too. Who was written within five minutes of the last write of
  all was playing at the end, and where. Only if that last write is no older than 15 minutes: after a longer pause everybody comes back as after a night.
- **Who counts as playing at the end.** The records also hold everybody who logged out in peace. A character who does anything is written about every 45 seconds; one who stands and reads may not be.
  - For a missed step: written within five minutes of the last write of all, the time a friend may stand still and is still credited. Whoever left through the menu three minutes before the crash counts too. That costs nothing: nobody waits
    for them, and a step taken beside the place they stood in is handed to them if they are back within half an hour.
  - Two characters of one account: the one played last.
  - For the lead, where the others do wait: within two minutes. A leader who went to bed earlier hands it over as always.
- **Also after an orderly stop with nobody on:** its file is empty, so the records are asked as well. Whoever had left in the last five minutes counts as above.
- **Proof:** `server/test/reloading1560.test.ts` ("1564", three tests: the list cut off; a record last written six minutes before; two characters of one account) and `leadback1563.test.ts` ("1564"): a real server stopped, its file destroyed, and started on the same
  data. The one for the lead was seen red before the fix; the one for the step is the old test of a file cut off, which showed the step missing. Not played, and no real crash.
- **Needs:** server rebuild only.
