# 1551: a werewolf who had lost a dream stayed without the next one

- **Where:** `server/src/core/stuckrepair.ts` (`DREAMS`), the login repair of [942](942-characters-stuck-before-the-fixes.md).
- **What the player notices:** a werewolf hunts night after night and Hircine sends no further dream. The bear hunt, the frost giant and the wild hunt never
  begin. Or: they have the curse and never change at all.
- **Who:** characters who lost the connection or the page in the seconds around a dream ([986](986-dream-count-lost-with-the-link.md)) or around the moment they
  became a werewolf (1156). Those are fixed for new cases; the characters were not repaired. **Severity:** high for each of them, and rare.
- **Root cause:** `WereChangeScript` writes a dream's stage and its own `dreamcount` in one go. The stage was kept, the count was not. The script itself is started in
  the same go as `PCWerewolf` 1, and that was kept without it.
- **Fix (OT3-2762):** at the login of a werewolf (`PCWerewolf` 1): the script runs, because nothing in the game stops it; and the count is at least 1, 2 or 3 when
  BM_Ceremony2, BM_BearHunt2 or BM_FrostGiant2 stands at 10 or more. It is never lowered. Not for the cured, and not while the Ring of Hircine is at work.
- **Proof:** `server/test/lostscript1550.test.ts`; the count beside each stage and the one place that starts the script are read from the retail files there.
  Read and tested, not played.
- **Needs:** server rebuild.
