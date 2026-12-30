# 2540: the page was closed as the hunt began, and Hircine never spoke

- **Where:** Mortrag Glacier: Entry (`hircine1Script` on `bm_hircine`); `openmw/files/data/scripts/mp/quests.lua` (`armOwnCellWatches`), `server/src/core/stuckrepair.ts`.
- **What the player notices:** they are carried off to the glacier, and the page is closed or reloaded in the seconds before Hircine begins. Afterwards he stands there and says nothing.
  `BM_WildHunt` stays at 20 (25 for a werewolf); his 30 never comes.
- **Who:** anybody whose page ends in that moment, and characters whose page was reloaded during his speech before [1391](1391-forgotten-with-script-classes-off.md). **Severity:** medium.
- **They are not locked in.** The ticket says that Heart-Fang stays hidden and a human cannot get on. He does not: nothing in the game's files ever hides him or Carius of the maze, the two `Enable` of
  `hircine1Script` find both standing already. The first key writes 50, the first gate opens, and Heart-Fang speaks to a human from 30 on. Lost are the speech, Carius's own scene (it asks for exactly 30),
  and the script that forbids teleporting in the glacier.
- **Root cause:** `wildhuntStartScript` writes 20, sets Hircine's `speech` to 1 and its own `waking` to 8 in one run. Stage and `waking` went out at once. `speech` waited for the page to have looked at him:
  it looked through its cell every 5 s, so for up to 5 s after an arrival it knew nobody there. `waking` 8 never tells him again.
- **Fix (OT3-3458):**
  - the page looks through a place one second after the server's state of it is there, and again in the frame in which it writes a stage. So the stage and his `speech` leave together; for a werewolf, who writes no
    stage at that moment, he is known long before the 5 s of the fade are over;
  - at the login: `BM_WildHunt` 20 or 25, `waking` 8 and no `speech` on record: `speech` is set to 1, and he speaks from the beginning. Whoever has gone on to 50 is left alone (see above).
- **Proof:** `server/test/huntspeech2540.test.ts` (the game's own scripts: silent for good without the repair, 30 with it; Heart-Fang speaks at 50; the login, wired) and the Lua runner's "finding 2540".
  Not played. `s725` plays a login in the middle of the speech, not in this gap.
- **Needs:** engine bake (Lua) and peer image (server). In the live build 8093645c: yes.
