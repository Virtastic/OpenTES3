# 186: Akulakhan and the Heart chamber's bridge stand again after a relog (EndGame's PlayGroup is never kept)

- **Where:** Morrowind.esm/Bloodmoon.esm global script `EndGame` (started by `DagothDoorDetector` once `HeartDestroyed`
  is 1): `"in_akulakhan00"->PlayGroup, Death1` and `"in_dagoth_bridge00"->PlayGroup, Death1`. Engine:
  `mwmechanics/character.cpp` `persistAnimationState` (scripted animations go into `RefData::mAnimationState`, kept
  across cell unloads and written to a save). Server: no capture for PlayGroup (`scan-quests.mjs` `UNCAPTURED_CMDS`,
  KNOWN-LIMITS-V2 "commands with no table entry").
- **What:** EndGame runs once per character (it writes `C3_DestroyDagoth 20`, sets `DestroyBlight -1` and stops
  itself; the detector never starts it again). Its two Death1 animations (Akulakhan collapsing, the bridge falling)
  play on the destroyer's engine only and live in that engine's RefData. Vanilla OpenMW keeps them in the save, so a
  returning player finds the wreck. A browser client never loads a save: after a relog (or any new session) the
  character's engine builds the chamber from the content files, nothing replays the two groups, and Akulakhan stands
  whole on its bridge with Dagoth Ur gone and the Heart disabled (`LorkhanHeart` hides itself on CellChanged from the
  restored `HeartDestroyed`).
- **Reproduce:** destroy the Heart (s963's route), log out, log back in and walk into Akulakhan's Chamber: Akulakhan
  and the bridge are intact. Single player: save, load, re-enter: both stay collapsed.
- **Who:** every character who returns to the chamber after the ending in a later session. Friends are not involved:
  B never saw A's collapse (per-character, correct).
- **Severity:** low (cosmetic, no quest, item or route depends on it; the Facility Cavern exit and Azura are reached
  the same way).
- **Checked and not a defect (this pass):** the heart's own Disable on re-entry is per character (a human's toggle of
  a content ref in a peer-held cell is refused, OT3-166; the peer's copy is dropped, `peerClientLocals = "drop"`), so
  A's ending never removes B's Heart. The Sotha Sil lever-doors (178) would have the same lost-animation shape, but
  only the lever's own locals are filed (activation watch), not the door's `.state`, so after a relog lever and door
  agree again (door closed, state 0) and one pull opens it. Divayth Fyr's cure (109, 134), the blight cloud and the
  seven ash vampires (phase refs at `c3_destroydagoth:20`) and Azura's ring (phase ref, per character) are covered.
- **Fix design (not done, time-boxed):** a per-character `anim` fact for terminal scripted groups (a stage-gated
  PlayGroup on an activator whose group does not loop): the scanner lists them with their stage (EndGame's two at
  `c3_destroydagoth:20`), and the client plays the last group at its end (`skipAnim`) when it loads the cell for a
  character at or past that stage. Status: **open, verdict only.**

- **Fix (OT3-1669):** the character's journal stage is the per-character fact (restored at join). The scanner's
  `terminalStageAnims` lists every terminal group (Death, DeathN) a script plays under a journal stage (an enclosing
  `GetJournalIndex Q >= N`/`== N`, or the one stage the script writes); over the retail scripts that is exactly
  EndGame's two at `c3_destroydagoth:20` (rockslide's Death1 is cell-gated, cavein_script's is activation-gated and
  drowned's are actors: not stage effects). The client's `scripts/mp/stageanims.lua` holds that list
  (`server/test/stageanims.test.ts` keeps it equal to the scanner on retail data); its global `onObjectActive` attaches
  `scripts/mp/stageanimself.lua` to a listed object when this character's journal is at or past the stage, and that
  script plays the group at its end and holds it (`playBlended`, `startPoint = 1`, `autoDisable = false`, Scripted
  priority) on attach and on every activation. No C++ change. Proof: Lua runner (finding 186), the test above,
  scenario s1579 (written, not run; logs `[mp] stageanim held in_akulakhan00 death1 completion=...`). Needs an
  engine rebake. Status: **fixed, unbaked.**

- **Proof 13 (2026-12-04, ~/opentes3-work/logs/proof13b.out): s1579 FAILED twice, the fix was incomplete.** After A's
  relog into the chamber the client logged no `[mp] stageanim` line at all. The cause: a relog boots straight into
  Akulakhan's Chamber, so the cell (and its activators) goes active BEFORE `MP_JournalSync` restores the journal;
  `onObjectActive` read `c3_destroydagoth` at 0 and never looked again. The scenario is right; the fix was wrong.
  **Follow-up fix (OT3-1669):** `stageanims.lua` keeps each listed object it left alone, and `quests.lua` calls
  `stageanims.recheck` right after the journal sync, reading the restored journal (its own cache, as an engine apply
  can still be queued) beside the engine's stage. Lua runner: 4 new finding-186 checks (fail before: no `recheck`).
  Needs an engine rebake; s1579 is its proof. Status: **fixed, unbaked.**
