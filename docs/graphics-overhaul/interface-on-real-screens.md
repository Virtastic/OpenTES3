# The interface on real screens (23 December, OT3-2956, OT3-2957)

Windows, text and pictures on the screens players have, worked out from the layouts, the page's size rule and the
engine's window code. **Counted and read, not seen:** no game was run for this. Sharpness on dense screens has its own
note, [`ui-hidpi-gui-scale-text-icons.md`](ui-hidpi-gui-scale-text-icons.md); the figure's edges are in
[`ui-inventory-doll-hidpi-aliasing.md`](ui-inventory-doll-hidpi-aliasing.md).

## Which line decides the size

One unit of the interface is one CSS pixel: `window.__guiScale` (drawn pixels per CSS pixel, `play/index.html`) times
the player's `[GUI] scaling factor`, in the constructor and in `windowResized` of `windowmanagerimp.cpp`. So text is as
large as 16 px text on any web page, and grows with the system's scaling and the browser's zoom. Since OT3-2956 both
places end in `webGuiScale` (`webguiscale.hpp`): never fewer than 640 x 550 units.

| screen (maximised browser) | room, CSS px | picture, share of the screen's own pixels | letter height, screen px |
|---|---|---|---|
| 1366x768 | 1366x633 | all | 16 |
| 1366x768, zoom 125 % / 150 % | 1093x506 / 911x422 | all | 18 / 18 (was 20 / 24, and did not fit) |
| 1280x720, zoom 125 % | 1024x468 | all | 17 (was 20, did not fit) |
| 1920x1080 at 150 %, zoom 100 % / 125 % / 150 % | 1280x585 / 1024x468 / 853x390 | all | 24 / 26 / 26 (was 24 / 30 / 36, the last two did not fit) |
| 1920x1080, 2560x1440 | 1920x945, 2560x1305 | all | 16 |
| MacBook Air, DPR 2 | 1440x790 | 0.94 | 32 |
| 4K at 100 % / 150 % / 200 % | 3840x2025 / 2560x1305 / 1920x945 | **0.72 to 0.74** | 16 / 24 / 32 |
| 3440x1440 | 3440x1305 | 0.94 | 16 |

The browser's bars and the task bar are taken as 135 px; with a bookmarks bar it is some 30 less.

## Verdicts

| what | verdict |
|---|---|
| Windows taller than the picture (race 433, review 428, enchanting 448, level-up about 480 to 500, Options 550) | **fault, mended: OT3-2956.** Most have no title bar to drag by, and the buttons are at the lower edge. Options lost its OK at 468 px of height and its tabs as well at 422; level-up lost its OK at 390; race, review and enchanting showed 15 px of theirs at 390 and next to none with a bookmarks bar |
| A change of size with a window open (full screen on or off) | **fault, mended: OT3-2957.** Inventory, statistics and dialogue kept the old layout; the inventory also its old place |
| Every other window at a change of size | in order: those in the middle are put there again by MyGUI, the others keep their share of the picture |
| Books, scrolls, journal | in order at every size: their layer scales itself to 600 x 520 |
| Low tier, lighter resolution steps | in order on both renderers: the step is the world's (`renderWidth`), the interface is drawn at the canvas's size after it |
| Text on screens up to 4 megapixels | drawn pixel for pixel at 100 %; at 125, 150, 200 % or with a zoom the picture was often one pixel too wide or high and soft round the middle: **mended 24 December, OT3-1521**. Letters made at the next whole scale |
| Text on 4K | soft: a fact of the 4 megapixel budget, judged on 22 December (HU1 waits, `ui-hidpi-gui-scale-text-icons.md`) |
| Zoom changed in play, or full screen from a small window | letters stay as made at the start until the page is loaded again: a little soft (books 1.14 to 1.21 times enlarged after F11). HU2, after Christmas |
| Cursor and hit areas | in order: page, SDL and MyGUI divide by the same scale, and the scale has one owner (`getScalingFactor`) |
| World map, local map | in order: both sides share one factor. The local map's pictures are made for the scale at the start |
| Figure in the inventory | in order: within 2 % of its proportions down to the smallest window |
| **Head in the race menu** | **open.** A square picture (512 x 512, `characterpreview.cpp`) is shown in a frame of 237 x 216, so the head is 10 % too wide against its own mesh. OpenMW does the same everywhere; what the original shows is not known here. Mend if wanted: draw it with the frame's proportions, nothing is cut off then |
| Very wide window | matter of taste: a conversation is 0.7 of the width, 2400 px on 3440. The player can drag it and it is kept |
| A strip narrower than about 640 CSS px | the interface shrinks to fit. In a tall strip the inventory's list has some 20 units left beside the figure until the window is widened. Rare (phones are sent away at the sign-in); not mended |

## 25 December: window by window

Worked out from the layouts, the defaults in `settings-default.cfg` and the game's own font (`MysticCards.ttf`). Nothing was run. A
unit is a CSS pixel, except where the interface shrinks to keep 640 x 550 units. There is no slider for its size: the
browser's zoom is it (finding 2114), so "size" below is the zoom or the system's scaling. Bars open: 135 px less in height.

| screen | picture, units | letters, CSS px | alchemy: rows of ingredients, before and now | inventory: units for the kinds, rows of them | things of the bag in view | topics in view |
|---|---|---|---|---|---|---|
| 1280x720 | 1280x585 | 16 | 0.6, now 2 | 472, 1 | 22 | 6 |
| 1280x720 at 125 % | 1204x550 | 13.6 | 0.6, now 2 | 444, 1 | 20 | 6 |
| 1366x768 | 1366x633 | 16 | 0.6, now 2 | 501, 1 | 33 | 7 |
| 1366x768 at 125 % | 1189x550 | 14.7 | 0.6, now 2 | 438, 1 | 20 | 6 |
| 1536x864 | 1536x729 | 16 | 0.7, now 2 | 560, 1 | 52 | 9 |
| 1920x1080; 4K at 200 % | 1920x945 | 16 | 3 | 692, 1 | 96 | 14 |
| 2560x1080 | 2560x945 | 16 | 3 | 980, 1 | 138 | 14 |
| 3840x2160 at 100 % | 3840x2025 | 16 | 16 | 1351, 1 | 500 | 36 |
| half of 1366 | 683x633 | 16 | 0.6, now 2 | 194, now 2 | 12, now 8 | 7 |
| half of 1920 | 960x945 | 16 | 3 | 260, now 2 | 36, now 30 | 14 |
| upright 1080x1920 | 1080x1785 | 16 | 13 | 154, now 3 | 39, now 36 | 31 |

In full screen (F11) the picture is 135 units higher, and every laptop is one step better.

| window | least or fixed size | does it fit, are its buttons in reach | texts too long, long lists |
|---|---|---|---|
| Race, class, birth sign, own class, review | 640x433 the largest | everywhere | the review has 161 units for the name: some 18 letters, then it is cut on the left |
| Inventory | shares, 0.45 x 0.38 | **2802** below 383 units beside the figure | 500 things: 10 to 25 pages sideways on a laptop, 6 at 1920x1080; the kinds and the search shorten it, a larger window is remembered |
| Magic | 0.36 x 0.51 | everywhere | the longest names take 251 units, 60 more for the cost: they fit from a picture of about 1000 units on |
| Map, statistics | shares; statistics 244x114 | everywhere; below 244 units of its own the skills go away, as made | a class of one's own longer than about 24 letters is cut on the left at 1366 |
| Journal, books, scrolls | their own layer, 600x520 | everywhere | long names of quests break |
| Conversation | 380x230 | everywhere | topics break into lines; 200 of them are 29 pages at 1366x768, 15 at 1920x1080; the wheel moves a topic and a half |
| Trade, container, companion | 428x245, 245x145, 245x145 | everywhere; **2803** after Shift and a double click | names only in tips |
| Enchanting, making spells | 560x448, 560x394 | everywhere | effects scroll sideways |
| Alchemy | 425x360, now 424 | buttons yes, **2800** | the box of effects shows five of at most eight; as OpenMW |
| Repair, training, spells to buy, travel | 500x290 the largest | everywhere | lists scroll |
| Level-up, waiting, Options | 640x550 the largest | everywhere (OT3-2956) | |
| Questions of scripts | 400 wide, as high as needed | the highest of the 219 in the three files is 362 units | |
| Tips | as large as needed | **2801** | a name wider than the picture scrolls |
| Social, trading with a player | min(840, 94 %) x min(580, 88 %) | everywhere (1940, 1941, 1947); on touch 1948 | names of players have at most 20 letters; long names of things break or end in dots |
| Chat | min(440, 42 %), as high as the screen allows | everywhere (1940) | tabs take more lines |
| Start page, sign-in, characters, file helper, error boxes | their own scroll | everywhere (1941, 1945); the loading screen has nothing to press but the credit line | names end in dots |

- **Made smaller:** windows keep their share of the picture and are pushed inside it; the player's own place is not
  overwritten by that and is back with the old size. Windows without a place of their own stay in the middle.
- **Too small to read:** no window has letters below 13.6 CSS px, the page none below 13. The smallest are the names on
  the party's strip: 13 units, 11 CSS px on 1280x720 at 125 %. On a laptop zooming makes the
  game's texts at most 1.15 times larger (633 of 550 units), for the windows need the room.

## What to look at in a picture

1. 911 x 422 at ratio 1.5 (1366x768, zoom 150 %): the race menu and Options, whole, with their OK buttons.
2. 2560 x 1305 at ratio 1.5 (4K at 150 %): a journal page and the inventory, for how soft text is there today.
