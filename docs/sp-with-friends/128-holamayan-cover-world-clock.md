# 128: the Holamayan cover ran on the world clock: waiting to dawn never opened it (OT3-1592)

- **Where:** `HolamayanCover` (Morrowind.esm, on `ex_holamayan_cover_01`), classed `world` by the
  scanner (Rotate, SetAtStart). The sim peer ran it and relayed its pose (OT3-307 scriptfx).
- **What:** the cover over the Holamayan monastery door opens only between 6 and 8 and between 18 and 20
  GameHour. A rest or a wait moves only the character's own clock (OT3-1096). The peer judged the cover
  by the world's hour, so a player who waited to dawn as in vanilla still found it shut. The visit
  Mehra Milo sends you on (main quest) needed a real-time wait of up to about 40 minutes at time scale 30.
- **How to reproduce:** reach Holamayan at the world's 12:00 and wait until 07:00. The cover stays shut
  until the world clock reaches 06:00.
- **Who:** every character on the main quest, alone or with friends.
- **Severity:** medium (a main-quest entrance, finding 003's class).
- **Fix:** a `client` override in `server/tools/script-class-overrides.json` (textHash
  d5e66f8babc58e76), like the water levers (OT3-943). Each client turns its own copy by its own
  clock. The cover is collision only, and no peer logic reads it. Script poses are kept in memory only, so no stale
  pose lingers.
- **Audit:** these are all the non-client scripts that read GameHour. werewolf_connor and werewolfwilderness
  are shared creatures that change by the world's night, which is the drawn sky, as designed. torchdayscript,
  torchnightscript, mockchangescript, werechange2script and messagetest are not attached to anything placed.
- **Proof:** holamayancover.test.ts fails on the old code (no override). The retail text hash was checked
  against Morrowind.esm. It needs the phase tables (peer rebuild) and the client tables (engine rebake). Not played.
- **Scenario (pass 55):** s1558 (`s1558-holamayan-cover-own-dawn.mjs`, plan test `s1558plan.test.ts`): the world clock
  frozen at 09:00, A and B outside the load door on 19,-4; A waits 22 h to 07:00; the cover's locals
  (lscript:) must read BeOpen 1 and open 1 on A's engine and BeOpen 0, open 0 on B's; A then goes in. On the old
  code A's copy never ran. Written, not run.
- **Audit, pass 55 (every script not run on the client that reads GameHour, Day, Month, Year or DaysPassed, from the
  scanner's classes on the three masters):** the four "come back tomorrow" day counters (WaitOneDay, NarisaAdus,
  BolsIndalen, BrynjolfrScript) are classed world but taken client by `[sharing] personalDayCounters` (OT3-777, on by
  default). NibaniWaitOneDay, Pub_TelAruhn_Plot and the Raven Rock rent script ("begin") are `both` only because
  nothing attaches or starts them (dead in vanilla; the live rent scripts are the publicans' pub_* own-local
  scripts, finding 016). FraldScript only declares a local named daysPassed. The werewolves and the unattached
  torch/test scripts are as above. The other entries of script-class-overrides.json (the water levers,
  sotha_machine2) read no clock. No new defect.
