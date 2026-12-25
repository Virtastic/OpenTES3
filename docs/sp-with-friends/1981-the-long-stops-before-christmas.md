# 1981: the stops of a second or more before the Christmas release, by cause and situation

- **What for:** the "before" for reading the live log on 26 December. **Ticket:** OT3-3207. Counts only.
- **Source:** the live log of build 8093645c, 10 to 23 December: 9,197 windows of 5 s in play. 127 hold a stop of 1 s or more: in 87 the game waited for files for at least half of
  the stop, in 40 it did not ([1980](1980-stops-that-nothing-named.md)). **No stop had a shader or a program link as its cause.**
- **How sure:** the live build names a file only for the first 30 slow reads of a page and cannot tell an open menu. So for most stops in the same place the file is not known. One stop can wait for several files; the numbers in that column are files, not stops.

## With a file: 87

| situation | stops | sessions | longest | files, where the log names them | mended by | covers this situation? | on 26 December |
|---|---|---|---|---|---|---|---|
| through a door | 33 | 13 | 8.5 s | in 23 stops none; else textures 7, models 3, greetings 2, sound 1 | [2074](2074-a-house-entered-before-its-files.md) (page); greeting 920 | yes; before 2074 nothing did | **empty from about 25 Mbit/s up**; on slower lines a few seconds for a large house |
| the same place | 32 | 9 | 6.8 s | in 23 stops none; else fight music 4, textures 3, voices of fighters 2, greetings 2, model 1 | 921 (music), 920 (voices), 660, 661, 1662 (textures) | yes for music and voices: a track or a line starts only when all of it is here | **empty** for `music/` and `sound/vo/`; the rest nearly |
| in a fight | 7 | 4 | 3.0 s | in 5 stops none; else fight music 2 | 921, 920 | yes for music and voices | **empty** for both |
| trip or teleport outdoors | 6 | 5 | 14.9 s | in 2 stops none; else textures 2, models 2 | 922 (Travel window, Recall), 2074 | Interventions and teleports by a script: only 2074 | shorter: 2 to 7 s at 25 Mbit/s with nothing here |
| up to 5 s after a door | 4 | 4 | 1.2 s | in 2 stops none; else fight music 2, voice 1, model 1 | 921, 920, 2074 | yes | **empty** |
| up to 5 s after a border | 3 | 3 | 1.5 s | in 1 stop none; else fight music 2 | 921 | yes for music | **empty** for `music/` |
| after a trip | 1 | 1 | 1.1 s | none | 2074 | yes, if it was the place's own files | empty |
| on foot over a border | 1 | 1 | 1.3 s | none | 661, 1662, 1663, 2074 | yes | empty |
| right after loading (30 s) | 0 | | | | | | |
| talking | 0 seen | | | | | | menus: not to be told in this build |

Seven of the 33 at doors are one session on a low-memory device, out of a house it had just entered: about 115 reads of 9 ms each, pieces thrown out of memory and read back from the
disk. Findings 1663 (parts of 512 KB) and 1668 cover that; estimated at 0.3 s, not measured.

The stops lie in few sessions: 17, 16, 11, 9, 8, 7 and 6 of the 87 in seven of them. 41 came after more than 20 minutes of play.

## Without a file: 40

| situation | stops | sessions | longest |
|---|---|---|---|
| the same place | 19 | 7 | 4.8 s |
| through a door | 6 | 6 | 1.3 s |
| right after loading | 6 | 5 | 1.9 s |
| in a fight | 4 | 3 | 4.1 s |
| trip | 3 | 2 | 1.1 s |
| after a border, after a door | 2 | 2 | 2.8 s |

Those at doors and on trips are the engine's own work in a load ([1214](1214-first-step-off-the-ship.md)): timed, not mended. For the others the new build writes `still=` (1980).

## Every change of place, not only the long ones

The longest frame of the 5 s window, ms: middle / nine in ten / longest; then without the waits for files, which is what is left if every file were here.

| change | windows | as it was | without files |
|---|---|---|---|
| into a house, first time | 78 | 267 / 2536 / 8457 | 146 / 385 / 677 |
| out of a house, first time | 26 | 500 / 1250 / 1735 | 348 / 1058 / 1686 |
| out of a house again | 94 | 367 / 851 / 1385 | 333 / 784 / 974 |
| the same, low-memory device | 23 | 617 / 1550 / 1650 | 391 / 458 / 547 |
| a far place, first time | 19 | 933 / 2083 / 14896 | 582 / 957 / 1103 |
| a border on foot, first time | 117 | 67 / 233 / 1334 | |
| a border on foot again | 104 | 50 / 104 / 522 | |

So with every file here one row still reaches a second in its slowest tenth: **out of a house for the first time**, by the engine's work alone.

## How to read it on 26 December

The new build names the file in every window (`stops=`, finding 1769; the command is in `docs/PLAYTEST-OPS.md`, "Which file did the game stand still for?").

- Any `music/` or `sound/vo/` with `net`: 920 or 921 does not hold. There should be none.
- `cell<n>,...,net,` with 1000 ms or more: 2074 does not hold, or the line is slow. Compare with the player's line before calling it a fault.
- `cell<n>,...,dev,`: the device's disk, not the line (1663).
- `place<n>,...,0,net,`: a file nobody had named. The name says which list is missing it.
- Compare rates, not counts: here 127 windows in 9,197, or 14 in 1,000; with a file 9 in 1,000.
