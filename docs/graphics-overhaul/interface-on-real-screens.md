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
| Text on screens up to 4 megapixels | in order: drawn pixel for pixel, letters made at the next whole scale |
| Text on 4K | soft: a fact of the 4 megapixel budget, judged on 22 December (HU1 waits, `ui-hidpi-gui-scale-text-icons.md`) |
| Zoom changed in play, or full screen from a small window | letters stay as made at the start until the page is loaded again: a little soft (books 1.14 to 1.21 times enlarged after F11). HU2, after Christmas |
| Cursor and hit areas | in order: page, SDL and MyGUI divide by the same scale, and the scale has one owner (`getScalingFactor`) |
| World map, local map | in order: both sides share one factor. The local map's pictures are made for the scale at the start |
| Figure in the inventory | in order: within 2 % of its proportions down to the smallest window |
| **Head in the race menu** | **open.** A square picture (512 x 512, `characterpreview.cpp`) is shown in a frame of 237 x 216, so the head is 10 % too wide against its own mesh. OpenMW does the same everywhere; what the original shows is not known here. Mend if wanted: draw it with the frame's proportions, nothing is cut off then |
| Very wide window | matter of taste: a conversation is 0.7 of the width, 2400 px on 3440. The player can drag it and it is kept |
| A strip narrower than about 640 CSS px | the interface shrinks to fit. In a tall strip the inventory's list has some 20 units left beside the figure until the window is widened. Rare (phones are sent away at the sign-in); not mended |

## What to look at in a picture

1. 911 x 422 at ratio 1.5 (1366x768, zoom 150 %): the race menu and Options, whole, with their OK buttons.
2. 2560 x 1305 at ratio 1.5 (4K at 150 %): a journal page and the inventory, for how soft text is there today.
