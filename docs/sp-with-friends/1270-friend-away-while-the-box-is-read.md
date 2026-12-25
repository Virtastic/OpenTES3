# 1270: a friend whose page closed while the leader read a message box missed what the box set, for good

- **Where:** `server/src/core/quests.ts`, `creditLocals` and `noteOwnLocal` (findings 096, 395, 885).
- **What:** a stage can come with a local of the object that wrote it, and the friend who is credited the stage gets that local
  too. When the script opens a message box first, the local comes only when the writer has closed the box, up to 10 minutes after
  the stage. When it came, the server looked for the friend among the players in the world; one who had dropped or was reloading
  was not there, and the value was thrown away. The wait was also kept under the writer's connection number: a writer who reloaded
  with the box open, came back and clicked again, reported it to nobody.
- **Who is affected:** a party in which somebody drops or reloads in those minutes:
  - TR_SothaSil 50: the friend's own copy of Almalexia stays hidden in their own world until they click the body themselves;
  - TR_ShowPower 90: the levers of the weather machine read `PowerOn` 0;
  - BM_Smugglers 93, BM_Beasts 30 and 40 (the arrow cannot be taken out of the bear).
- **Severity:** medium: at Sotha Sil's body the friend can click it too; for the bear there is no second way.
- **Fix:** the wait is kept by character on both sides, and a value for a friend who is away is written on their character, where the
  next load of the cell reads it.
- **Proof:** `server/test/questcredit.test.ts` ("finding 1270"), which failed before. Server rebuild. OT3-2433.

**With script classes off** this was not cured until [1391](1391-forgotten-with-script-classes-off.md): the page did not file the bear's `companion`.
