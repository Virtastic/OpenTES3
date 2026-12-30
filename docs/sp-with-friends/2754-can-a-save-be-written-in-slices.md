# 2754: can a save be written in slices? A note, no change

- **The question:** a save is written in one frame, and the picture stands still for it. Can the work be spread over several frames without a half save ever being taken for a whole one?
- **Who:** the single-player game only. Online there is no save (`saveGame` refuses; the server keeps the character).
- **By reading only (25 December 2026).** How long a save takes in the browser is not known. The engine writes it into its log every time (`'Quicksave' is saved in 123ms`), but no kept log
  has the line. From OT3-3697 on the line also says the parts: `(begin 1, menu picture 40, collect 70, file 9)`. s2461 saves twice in the small demo and prints it; a long game with many visited cells is what counts, and nothing measures that yet.
- **How to read "collect":** it is not only the writing of records. The "Saving" bar draws whole pictures in it (the first after about 50 ms, then at its own rate), and a wait for the
  map's read back, begun in "begin", falls there too. On a long save that can be a good part of it.

## Short answer

- **A half save taken for a whole one: no danger, that is solved already** ([1089](1089-half-a-save-replaces-the-good-one.md)). The new save goes into `<name>.partial`, its size is compared, and only the
  rename puts it in the old one's place. The next start throws a left `.partial` away. The page may store it to the device half written; that does no harm, for the same reason.
- **But the slices themselves would be of different moments, and that is the danger.** With the game running between them a save could be whole, load, and be wrong.
- **So: do not slice the writing of the world while the game runs.** What can be moved out of the frame safely is what comes after the world has been written, and perhaps the picture.

## Why the world must be written in one moment

The records are written one after the other and belong together (`StateManager::saveGame`):

- the player's pack is written after the cells. A thing picked up between the two is in the save twice, one put down is gone;
- somebody who walks through a door between two slices is in both cells, or in neither;
- the Lua record holds the last number given to a new thing. Written first, a thing made afterwards gets a number that is given out again after loading;
- records made in the game (enchanted things, potions) are written before the cells that use them. One made between the two is missing, and the thing with it;
- the number of all records stands at the head of the file, counted before the first one is written;
- journal, globals and scripts: a quest step between two slices leaves a journal that says done and a world that says not yet.

Standing the game still between the slices avoids all of this, but then the player waits just as long, with a picture that moves. That is a nicer wait, not a shorter one, and the engine already has its "Saving" bar for long saves.

## What could be done, in this order

| | what | gain | risk |
|---|---|---|---|
| 0 | measure first: a time for each part (begin, menu picture, collect, file) in the log line that is there already (written with OT3-3697, not built), and a save of a long game | tells which of the others is worth it | none |
| 1 | the finished bytes go to the file in later frames: `.partial` in pieces, then size, then rename, then the page's store | the file's share only: a copy in memory, likely small | low. The next save, a load and quitting must wait for it or finish it first; "saved" may be said only after the rename |
| 2 | the picture for the menu: read back from the graphics card and packed as JPEG. Taken a frame earlier, or packed later | unknown; a read back can wait for the card | low to middle. It stands at the head of the file, before everything else, so the parts would be written apart and joined |
| 3 | the bytes of cells that are not loaded into the scene are kept from the last save, and only the others are written anew | likely the most in a long game: every cell ever visited is written each time | high. One change that is not noticed (a script, a restock, somebody who followed the player) makes a save that is whole and wrong. Only with a test that writes both ways and compares every byte |

**My recommendation:** 0 now, with s2461's figures; 1 or 2 only if their part is over 50 ms; not 3 unless a long game's save stops the picture for half a second or more. No slices of the world at all.
The autosave before a rest comes with the window open and just before the screen goes dark: hardly noticed. It is the quicksave (F5) in play that shows.
