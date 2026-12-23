# Movies, questions and waits: where the desktop stops and the browser does not

Written 2026-12-23. The desktop game stops inside some calls until the player has seen or answered something. The browser build cannot: the call
returns at once and the rest of the frame runs. This is the list of every such place in the game's own data and in the engine, and what comes of it.
**How far it is proven:** the scripts were counted over the three ESMs and read, the engine code was read to its end. No story movie has been
seen in a run: the harness has none of the files. s2134 plays a stand-in.

## 1. The movies

- `PlayBink` stands in ten scripts and in no dialogue result. Six of them can run. Nothing starts `WereChange2Script` or `wereDreamScript1` to `3`.
  An eleventh, `MockChangeScript`, has it in comments only.
- **All of what a script says after the movie is done in the same frame, before the movie is seen.** On the desktop it is done after.
- Since 2107 the movie starts when that frame is over. "Seen in the wrong order" below is what is left after that fix.

| Script, movie | The same frame, after it | Seen or heard in the wrong order |
|---|---|---|
| `AzuraEnd`: `mw_end` | Azura's idle, her ring appears, `C3_DestroyDagoth` 50, `A1_SleepersAwake` 50, controls given back | nothing: the journal's note and the ring are there when the movie ends |
| `MoonAndStar`: `mw_cavern` | the light goes out, the ring is taken, `A2_6_Incarnate` 50, reputation, the Nerevarine faction, six ghosts, two global scripts, topics | nothing. Before 2107 the sound of the ring was heard over the movie |
| `WereChangeScript`: `bm_werewolf1` (first change), `bm_werewolf2` (other nights) | "werewolf blood" goes (first change), the wolf's body, hunger, its spells, fade in over 5 s, or waking up | nothing: the fade begins, stands still during the movie and runs after it. Before 2107 the world was drawn unseen behind the picture |
| the same: `bm_ceremony1`, `bm_bearhunt1`, `bm_frostgiant1` | the dream's stage 10, `dreamcount`, Karstaag's doors (`bm_frostgiant1`), then the change as above | nothing |
| the same: `bm_ceremony2`, `bm_bearhunt2`, `bm_frostgiant2` | the stage 100, the summoned wolf or the hunter's wind as a spell, then the change as above | nothing |
| the same: `bm_wereend` | `BM_WildHunt` 25, `PositionCell` into the glacier, `wildhuntStartScript` | the glacier's loading screen comes before the movie, not after. Before 2107: a black screen while it loaded |
| `mazegate3Script`: `bm_endgame` | before the movie: `PositionCell` outdoors, the iceberg falls in. After it: Falx Carius if he lives, `BM_WildHunt` 100 | nothing: here the original teleports first as well. Before 2107 the wind there was heard over the movie |
| `hircineringScript`: `bm_werewolf2` | the wolf's body, its spells, fade in over 5 s | nothing |
| `ringviewScript`: nine of them, by a question with nine buttons | one flag | nothing: the inventory is there again afterwards, as in the original |
| the engine: two logos, the opening, the credits | the menu; the ship; the menu | the first logo is never seen (2110). The opening: finding 582 |

Three questions, the same answer for every script movie:

- **The file is missing.** The engine writes one line to its log, the movie is over on the next frame, and the script has done all the rest by then. The
  quest goes on. The player sees one black picture. The original does the same without the file.
- **Skipped at once,** by Escape or a click: nothing is lost, for the same reason. Escape did not work until 2106. A click did not end
  a werewolf movie until 2107.
- **The page is closed during it.** Nothing of that frame has left the page (734). The character is back before the scene, and it plays again.

**A friend in the party** beside them: the script runs on each page for its own player, so each gets the movie by their own story and at their own time. The
friend sees the other one stand still. Nothing hurts whoever watches (1306); the friend is not protected.

**A hidden tab:** the movie plays on, with its sound. The desktop stops it while its window is hidden. Not changed: the protection of 1306 ends after two minutes.

**Does the server hand the movies out?** Yes, whatever lies in the `Video` folder of its game files: the list leaves none out
(`net/mwdata-routes.ts`). They are read while they play, not before. **Not known here:** whether that folder on the live server holds the twelve
story movies. The laptop's copy holds only the opening, the two logos and the menu's background. If the server's does too, no online player ever sees one, and each scene is a
black flash. To check: `mw_end.bik`, `mw_cavern.bik` and ten files `bm_*.bik`.

## 2. The other places

| Where the desktop stops | In the browser | Result |
|---|---|---|
| Options, Lights, Reset: "would you like to continue?" | the answer was read before it was given | **Yes did nothing: 2108, fixed** |
| Options, language, and "GMST overrides": "needs a restart" | the note stands, the setting is stored at once | no fault: nothing hangs on the answer |
| Options, antialiasing: "needs a restart" | not asked, it takes effect at once | no fault |
| Loading a save with other mods, or in another order | the question is kept and put on the next frame | no fault (mended before: OT3-608) |
| After a death: load the last save? | the desktop does not stop here either; online the server answers a death | no fault |
| A script's `MessageBox` with buttons (48 retail scripts ask `GetButtonPressed`) | the desktop does not stop: scripts ask frame by frame, in the same code | no fault of this kind. A page closed with the question open: 171, 172, 173, 436, 885, 981, 1270, 1458, 1850. Online the world does not stand still behind the box, so a player can be killed or moved while it is open: the box stays, and the answer waits until its script runs again. Only another question opened before that takes the answer away; the wolf door and the cave-in then ask nothing until the page is loaded anew. Read in the code, never seen, left so |
| Waiting, resting, training, travel, jail | the desktop does not stop: the windows count frame by frame in the same code | no fault of this kind. What is different online has findings of its own (592, 720, 1701, 126, 127, 153, 155, 198) |
| Character creation | no call waits for an answer; each window opens the next | no fault |
| The loading screen | both load in one call. The browser holds the screen up to 3 s longer for shaders, and the frames go on beneath it | no fault found |
| The clock of the game | the desktop's stands still during a movie. The browser counted the movie as game time | **2109, fixed** |
| New game: fade in from black after the opening | left out in the browser, it would lie over the movie | the ship is there at once instead of over a second; left so |
