# 167: party credit handed "the dart" (TR_DBAttack 20) to a friend who was awake

- **Where:** Tribunal's Dark Brotherhood start; tables (server/tools/scan-quests.mjs `sleepStages`,
  phase-quests.json `dreams`), party credit (server/src/core/quests.ts `dreamStage`).
- **What:** pass 105's leftover. After finding 166, stage 10 was the sleeper's own, but stage 20 (the sleeper
  holds the ebony dart from their private assassin) was still credited to an awake partied friend, who was
  told they had found a dart they never saw.
- **Reproduce:** two partied friends; A sleeps until the ambush, kills the assassin, takes the dart; read B's journal.
- **Who:** partied friends. **Severity:** low (journal entry; B's own ambush still comes).
- **Root cause:** in play, 20 is written only by db_assassinScript (the ambusher's local script, behind its own
  10). Tribunal also carries dbdartScript with the same line, but no object carries it and nothing starts it
  (script-classes `unreferenced`). Finding 108/166's rule needs every writer to be a sleep script, and the
  dead twin failed it. Same class as 108: a stage made by one character's private experience.
- **Fix (OT3-1641):** `sleepStages` takes the script classes and ignores writers nothing runs (no attachment,
  no StartScript, not startup), provided a live writer remains. Retail rescan (Morrowind+Tribunal+Bloodmoon):
  only `tr_dbattack` 20 is added to `dreams` (report dreamStages 7 -> 8); every other table byte-identical.
- **Hunt:** every retail script line `player->GetItemCount X ... Journal Q n` where X is carried only by actors
  that scripts spawn (PlaceAtPC/PlaceAtMe): the two dart scripts above, nothing else.
- **Proof:** questcredit.test.ts "a writer nothing runs does not make the sleeper's dart stage everyone's
  (finding 167)" fails before, passes after. Needs a peer image rebuild (tables); unbaked.
