# 1458: a reload while Hircine asked his question ended Bloodmoon's main quest for good

- **Where:** Huntsman's Hall in Mortrag Glacier (`hircine2Script` on `bm_hircine2`); `server/src/core/content-table.ts` (`scriptsToKeep`),
  `server/src/core/stuckrepair.ts`. With script classes off, as live today.
- **What the player notices:** at the end of the hunt Hircine appears, speaks and asks what makes a hunter great. Reload the page or lose the session
  before one of his aspects stands there (about a minute, more if you think about the answer) and the hall is empty. No Hircine, no question, nobody to
  fight. The journal stays at 85, or at 87 to 89.
- **Who:** anybody whose page starts again in that minute. **Severity:** high: the main quest of Bloodmoon cannot be ended.
- **Root cause:** his script begins at `BM_WildHunt` 82 and at no other stage, and writes 85 before he asks. What it remembers after that (`speech`)
  was filed by nobody: with classes off a page files only the scripts the server names.
- **Fix (OT3-2745):** his script is always named, like Taren Andoren's (1457). After a reload he asks again, or goes on where he was.
- **Characters already stuck** are repaired at their next login (942): at 85 he asks his question, at 87 to 89 the aspect they chose comes. Not when
  the aspect stands there or is dead, or when his script knows where it was.
- **Proof:** `server/test/hunthall1458.test.ts` plays his own script: with an empty memory no aspect ever comes; with it kept, and after the repair, it does.
  `fromzero1390.test.ts` on the retail files, failed before. Read and tested, not played.
- **Needs:** server rebuild. In the live build 8093645c: yes.
