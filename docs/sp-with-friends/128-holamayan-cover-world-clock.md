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
