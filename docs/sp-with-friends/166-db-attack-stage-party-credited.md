# 166: party credit handed "attacked in my sleep" (TR_DBAttack 10) to a friend who was awake

- **Where:** Tribunal's Dark Brotherhood start; party credit (server/src/core/quests.ts `dreamStage`),
  tables (server/tools/scan-quests.mjs `sleepStages`, phase-quests.json `dreams`).
- **What:** A sleeps, is ambushed (dbattackScript: GetPCSleep, WakeUpPC, PlaceAtPC "db_assassin<n>") and
  kills the assassin. The assassin's local script db_assassinScript writes `Journal TR_DBAttack 10` OnDeath.
  A partied friend B, awake beside A, was credited stage 10 ("I was attacked in my sleep...") and with it the
  Tribunal start (guard greetings to 30, Asciene Rane 50, the trip to Mournhold), without ever being attacked.
- **Reproduce:** two partied friends; A sleeps until the ambush, kills the assassin; read B's journal.
- **Who:** partied friends. **Severity:** low (a journal entry and a shortcut; B's own ambush still comes,
  since dbattackScript only stands down at 50).
- **Root cause:** finding 108 meant to keep this stage the sleeper's own (its comment names it), but its rule
  read only the WRITER's text for GetPCSleep. The writer here is the ambusher's local script, not the sleep
  script.
- **Fix (OT3-1640):** `sleepStages` also treats a local script as the sleeper's own when every object it is
  attached to is placed in no cell and is spawned (PlaceAtPC/PlaceAtMe/PlaceItem/PlaceItemCell, comments
  stripped) only by sleep scripts. Rescan of retail: only `tr_dbattack` 10 is added to `dreams` (next to
  A1_Dreams 1-15, A1_SleepersAwake 3, BM_WildHunt 20). Stage 20 (the ebony dart) stays credited: its other
  writer, dbdartScript, is a pick-up script, not a sleep one.
- **Proof:** questcredit.test.ts "the sleep ambusher's own death stage is the sleeper's alone (finding 166)"
  fails before, passes after. Needs a peer image rebuild (tables); unbaked.

## The rest of the Dark Brotherhood review (no defect)

- **Who is attacked:** only the sleeper. dbattackScript is client class (started per character by
  marktrstartscript); its spawns are private to the sleeper (s345, s458; finding 064's log line
  `world.actor_spawn_private_forwarded`). A friend awake in the same cell sees no assassin.
- **A friend sleeping in the same cell:** each sleeper's own script rolls its own chance, and each gets their
  own private assassin (s345). The script's locals (sleepOnce, attackOnce) live in each client.
- **The journal item:** ebony dart_db_unique is on the private assassin, looted by the sleeper; stage 20
  reads the looter's own pack.
