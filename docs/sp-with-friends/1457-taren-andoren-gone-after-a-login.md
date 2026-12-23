# 1457: a login while you follow Taren Andoren made him vanish for good

- **Where:** `server/src/core/content-table.ts` (`scriptsToKeep`). With script classes off, as live today. (With them on, see 1455.)
- **What the player notices:** in Mournhold you follow Taren Andoren for his wife (`MS_Adulterer`). Reload the page or lose the session during that
  walk, about a minute, and he is gone. The journal stays at 20: the stage at the end of the walk (30) can no longer come.
- **Reproduce:** `MS_Adulterer` 10, go near him until the journal says 20, reload the page, look for him in Godsreach.
- **Who:** anybody whose page starts again during the walk. **Severity:** medium: it stops the quest for good, but the time for it is short.
- **Root cause:** his script hides him while its memory is empty, and shows him again at stage 10 exactly. With classes off a page files only the
  scripts the server names, and the scanner's rules do not catch his: it can show him again, and it counts a death, so it looked harmless.
- **Fix (OT3-2734):** his script is always named, whatever the config's own list says. The walk itself is given back already: "he has arrived" is said
  again with the state of the cell (703, 1461).
- **Looked for others:** of all scripts on placed objects that run on the page, 22 hide their object while a memory is empty. The other 21 are kept
  already, or put it right themselves from the journal.
- **Not covered:** a character this has happened to already does not get him back.
- **Proof:** `server/test/fromzero1390.test.ts` on the retail files, failed before. Read and tested, not played.
- **Needs:** server rebuild.
