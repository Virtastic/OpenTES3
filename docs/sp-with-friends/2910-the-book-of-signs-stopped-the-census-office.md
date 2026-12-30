# 2910: opening the book on the birthsigns stopped the game for 7.6 seconds

**Status:** mended for the release of 1 January 2027, tests green, not played. OT3-3828. Page only, no new engine.

- **Where:** Seyda Neen, Census and Excise Office, a new character's first visit.
- **What a player saw (live, 2026-12-25, Chrome with WebGPU, engine 4909cc394447):** character creation stood still for 7.6 s, in
  two waits of 4,116 and 3,314 ms (`sfsStallMs=7642`, `sfsSlowPf=0/3`: nothing had named the files).
- **Who:** every new player who opens the book, once per browser. The slower the line, the longer. **Severity:** high.

## Cause

The files were `bookart/efoulkefirmament_warrior.dds`, `_thief.dds` and `_wizard.dds`. They look like the birthsign window's pictures and
are not: that window shows `textures/birthsigns/`, the class window `textures/levelup/`, and the page has fetched both ahead since
finding 662. These three are the pictures of **the book The Firmament**, which lies in that office so that one can read about the signs
before choosing one. No list named the picture of any book: they stand in a book's text, not in a cell. A book's pictures are read when it is
opened, with the game stopped, each with the 2 MB of the archive around it.

What else creation shows was held against the lists: all 13 sign pictures, all class pictures and the effect icons are in them, the
skill and attribute icons are among the bytes the start itself loads, and The Firmament is the only book with pictures in the ship or the office.

## Mend

- The three pictures (0.3 MB) are in the list a new character's menus are fetched with, while the ship is played (`newGameMenus`, index.html).
- The pictures of all other books (31 books, 4.3 MB, four places in the archives) follow for every player in idle time: one file at a time,
  behind everything the scene asks for, not on a line that saves data, not where the browser keeps nothing or is full.

## Proof

`chargenfiles.test.ts`: with the retail files, every sign, class and book picture on a new character's way must be in the page's list (red
before on exactly these three). `firstvisit2405.test.ts` plays a whole first visit against the page's own code on a simulated line: they are
on the device before the office is reached. **s2495** plays it in a browser on a line of 10 Mbit/s; not run.

## Second half (OT3-3832): the exact bytes of the menus, after the place behind the hatch

What the menus show was fetched in whole pieces of 2 MB only: 63 MB for the 22 MB they need. Their exact bytes come now too, once the
place behind the ship's hatch has its own, three seconds after its last list is in, and only as far as there is room: the pictures and
the beast races' skeleton first, then the heads and hair (`menuLists`, streamfs.js). Simulated, seconds after the controls are given,
before and after:

| line | memory | pictures | beast skeleton | heads and hair |
|---|---|---|---|---|
| 5 Mbit/s | high | 180 to 90 | 170 to 85 | 265 to 290 |
| 10 Mbit/s | high | 80 to 55 | 80 to 55 | 125 to 135 |
| 10 Mbit/s | medium | 75 to 50 | 75 to 50 | 120 to 125 |
| 10 Mbit/s | low | 75, no gain | 70, no gain | 115 |
| 25 Mbit/s | low | 25, no change | 25, no change | 45 |

Seyda Neen and the sky are there no later on any of them. `firstvisit2405.test.ts` holds the pictures at 60 s on 10 Mbit/s; red before.

Left: the heads and hair come up to 25 s later on a slow line, and the low tier gains nothing there (its memory is full of the place
itself). Who is in the office before the pictures still waits, for as long as three small files take.
