# Names and numbers the retail files decide, and the sky while the weather changes (pass 332)

**The second half of this search**, records, meshes, scripts and what the server's copies lose: [`differs-from-the-original.md`](differs-from-the-original.md) (pass 333).

OT3-1065, notes only, 2026-12-23. Method: a script looked up every name in `fsroot/openmw.cfg`, `settings-default.cfg`, the engine's string literals, our Lua and MyGUI files and the page in the directories of Morrowind.bsa, Tribunal.bsa, Bloodmoon.bsa, our asset pack and the engine's own files, and every record name in the three ESMs. **Everything here was read or looked up; nothing has been seen or heard in the game.**

## What is wrong

| # | name | what the player gets | who | state |
|---|---|---|---|---|
| 1 | `Weather_Snow_Cloud_Texture`, `Weather_Blizzard_Cloud_Texture`: ours said `Tx_Sky_*`, Bloodmoon has `Tx_BM_Sky_*` | **magenta clouds** in every snowfall and blizzard (a missing picture becomes the engine's magenta one) | everybody on Solstheim | OT3-2652, `76465368c` on `ot3-fan-hf15scen`; engine bake |
| 2 | `Weather_Blizzard_Ambient_Loop_Sound_ID, Blizzard`; the record is `BM Blizzard` | **a silent blizzard**: `SoundBufferPool::load` returns nothing, no message | everybody on Solstheim | OT3-2656, `93bc561ae` on `ot3-fan-hf15scen`; engine bake |
| 3 | `Question_1` to `Question_10` and `Level_Up_*` | **OpenMW's placeholder texts** instead of Morrowind's. The voice is retail, so it should ask another question than the window (question 10 is about a clown) | everybody who picks a class by questions; everybody who gains a level | OT3-2657, being prepared; needs a decision |
| 4 | `Moons_Masser_Size,55`, `Moons_Secunda_Size,20`; the original has 94 and 40 | **both moons too small**: Masser 41% and Secunda 50% narrower. With the right sizes Masser's picture spans about 19 degrees instead of 11, Secunda's 8 instead of 4 (computed) | everybody, every clear night | OT3-2660, `d1d95fed4` on `ot3-fan-hf15scen`; engine bake |

All four come from OpenMW's own template: its `files/openmw.cfg` still has the same lines. A desktop player never sees them, because OpenMW's launcher imports the player's `Morrowind.ini` over them. We have no such step.

**Row 3.** The original texts are Bethesda's, and this repository is public: do not commit them. The live server has no `Morrowind.ini` (the coordinator looked). Proposal: one is put there and served beside the other retail files, to the same accounts; the page turns the two sections into `fallback=` lines, as it already does for the films. Page and server only.

## What is in order

- Pictures and models named in the cfg and settings files: clouds of the other eight weathers, sun, glare, moons, stars, water, ripples, blood, raindrops, snow, ash, blight and blizzard. All exist.
- Sounds: rain, heavy rain, thunder 0 to 3, ash storm, blight, water. All are records.
- Names written directly in the engine and our Lua, as far as the search patterns catch them. Names put together while running were looked up by hand for potions, spell failure sounds, menu buttons and `VFX_Multiple2` to `8` only.
- `Question_N_Sound` names a path that does not exist, but the engine does not use it: it plays `vo\misc\chargen qaN.wav`, which does.
- Two retail sound records without a file (`sound test`, `spriggan resurrect`): retail's own gaps.

**The numbers.** All 469 values for weather, water, moons, blood, light, the inventory figure and font colours were compared with four copies of `Morrowind.ini` in public repositories, and 342 of them also with Wrye Mash's list of default weather values. Two of the four files were changed by their owners.

- **Only the two moon sizes stand in none of them.** Every other value of ours is in at least one file.
- Snow and Blizzard also match [values a player posted](https://www.gog.com/forum/elder_scrolls_series/missing_snow_settings) from an old installation, 59 values, except rows 1 and 2.
- Light: two files switch on a constant and a quadratic part, both with the value 0. By the code that gives the same light as ours, which has them off.

## Not checked

- `music/special/` (title, triumph, death): the server has a Music folder; whether these three are in it was not looked at.
- `mw_credits.bik` is not on the server (the coordinator's list of its Video folder). The title menu shows "Credits" all the same, and pressing it with the hosted files should do nothing but write a line to the log (read). From one's own files it plays. Small; no ticket.

## The sky while the weather changes (OT3-2654, low)

- When a change begins, `SkyManager::setWeather` loads the next cloud picture in that very frame: 512x512 uncompressed, 1 MB, its smaller sizes made at run time. `listAssetsToPreload` does not name the clouds.
- When it ends, a new texture object is made and uploaded again. On WebGPU the bytes were freed after the first upload (OT3-1653), so the picture is read and decoded a second time.
- The clouds lie in pieces 0 to 4 of `Morrowind.bsa` and 48 and 49 of `Bloodmoon.bsa` (2 MB each). **Two pieces are in no list that a player needs them from:** 4 (ash storm, blight) for a returning player, 48 (snow, blizzard) for everybody. The page can then stand still for a download when such weather begins. How long was not measured.
- Change: `29198a4a3` on `ot3-fan-hf15scen`, page only, with a test; not run in the game. Piece 4 comes after the start; piece 48 with the first Solstheim file that is asked for, the Travel window included.
- **Cost in bytes (computed from the archives and the page's lists):** a new character 0; a returning player one piece of 2 MB, once, if the device lacks it; Solstheim one piece, once; nobody else anything.
- The second upload at the end needs an engine change and is worth it only if a trace shows it.
- Multiplayer: none of this touches what is shared.
