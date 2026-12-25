# 1483: the body of an actor your quest had brought in went away eight seconds after the kill, with its things

- **Where:** `server/src/core/worldstate.ts` (`sendDeadHide`).
- **What:** the body of such an actor (finding 1482 says which) is kept for whoever killed it, with what is on it (findings 780 and 1140), and lies there at every
  later visit. In the visit of the kill itself it was hidden after eight seconds. Leaving the cell and coming back brought it back.
- **How to reproduce:** kill an actor a quest of yours has enabled and wait eight seconds.
- **Who:** everybody, alone or with friends. **Severity:** medium (coming back helps, if one knows it; in Sotha Sil one cannot leave without the band
  from Almalexia's body. Items on the quest item list are paid at the death).
- **Root cause:** a death written as a character's own fact hides the actor, once the death has been shown. Finding 071 took that hide away for the bodies of
  private fights, and 1140 let kept bodies lie at the next load of the cell. The hide of this kind of death still went out.
- **Fix:** a body that lies there at the next visit is not hidden in this one.
- **Proof:** `server/test/questmpbody1482.test.ts`, the case named 1483 (failed before the fix); found by `questmpmix.test.ts`, seeds 934, 935 and 939. The live
  build has the same hide (read).
  Server rebuild only. Not run in a browser.
- **Ticket:** OT3-2694.
