# 171: a shrine stops answering after a blessing (OT3-1645)

- **Where:** every object whose script asks a MessageBox question and waits for the answer in a
  local: the temple, Tribunal and Imperial shrines and altars (`shrineImperial`, `shrineTemple`,
  `shrineVeloth`... `QuestionState` 10/20 or 2), daedric amulets and rings (`messageOn` 1),
  `WolfDoorScript` (`controlvar` 1), `hircine2Script` (`speech` 11), the sealed treasury scrolls. That is 45 retail scripts.
- **What:** the maintainer, on live: "the shrine in Fort Frostmoth won't allow me to interact with it
  anymore". Activating it did nothing, every time, and a relog did not help.
- **Reproduce:** activate an Imperial altar and take longer than 6 s to answer "donate?". Then leave
  the cell, or relog, and come back: the altar is dead for that character.
- **Severity:** high. A shrine is a cure (blight, disease), and the player loses it for good.
- **Root cause:** `shrineImperial` sets QuestionState to 10 when it asks and to 0 on the answer. The
  activation's member watch (quests.lua, `MEMBER_WATCH_SECONDS` = 6) sent the 10 and had expired by the answer,
  so the 0 never went out. `storeCharMemberVar` filed 10 on the character, and every cell entry
  replays it (WorldCellState memberVars, PhaseView members). On the fresh engine no box is open, so
  GetButtonPressed returns -1 for ever, and OnActivate takes the `QuestionState == 10` branch and
  returns. The live DB held two such rows: Frostmoth's altar (10) and Samarys Ancestral Tomb (20).
- **Fix:** `scan-quests.mjs menuLocals` finds a script's menu-wait values. A value counts when it is
  set right after a MessageBox with buttons and read back by an `if ( x == v )` block that polls
  GetButtonPressed. doOnce flags and progress values such as WolfDoor's 2 and -1 are not caught. The
  scanner writes them to `menu-locals.json` (cell, ref, local, values). The server never files such
  a value: the rest state filed before stands. The replay (`withoutMenuWaits`, `memberReplay`)
  drops any that were filed before the fix, so the rows already on live heal with no DB edit.
- **Ships with:** a peer (tier2/prod) rebuild with phase tables. No engine rebake.
- **Proof:** `server/test/menuwaits.test.ts` (scanner rule on synthetic and retail
  shrineImperial/shrineTemple, content table, replay filter). It fails before the fix because the
  functions are missing. quests, questscan and membervar tests pass, and tsc is clean.
- **Follow-up (not done):** the client watch still expires mid-menu. A non-menu local that a script changes after
  6 s with no conversation is still lost (the finding 072/130 class).
