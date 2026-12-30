# 1980: three stops in ten of a second or more had no cause in the log

- **Where:** `play/index.html` (`omwHeld`, the telemetry line, the frame pump, `gpuWatch`).
- **What the player sees:** the picture stands still for 1 to 5 s in the middle of play, in the same place, and goes on.
- **Who:** at least 11 of 68 live sessions, on Intel, AMD, NVIDIA and Apple, WebGPU and WebGL2. **Severity:** medium.
- **Status:** cause open. This finding makes the next one tell. It mends no stop.
- **Careful with `timer`** in lines of builds before OT3-3713: a small one says nothing ([2770](2770-the-engines-start-was-told-as-a-stop.md)).

## Every live stop of 1 s or more (build 8093645c, 10 to 22 December, 12.8 h of play in sight, 5 s windows)

| what stood beside it | windows | sessions | p50 | worst | sum | on this branch |
|---|---|---|---|---|---|---|
| a file, just after a new cell | 40 | 15 | 1.5 s | 14.9 s | 97 s | shorter waits ([1215](1215-waits-for-two-megabytes.md)), more named ahead (1662, 1766 to 1768) |
| a file, same cell | 47 | 8 or more | 1.3 s | 6.8 s | 77 s | the same, and music (921; 11 of the 47) |
| **nothing, same cell** | **26** | **11** | **1.8 s** | **4.8 s** | **55 s** | **unknown** |
| nothing, new cell | 12 | 9 | 1.1 s | 1.8 s | 15 s | in part (826, 827, 1519); the load's parts are named (1214) |

**This estimate was too kind for doors, see [2074](2074-a-house-entered-before-its-files.md):** it gives each read the line to itself. What is left of the 87 file stops, estimated from the number of reads and not measured: at 100 ms a read at most 29 would still last 1 s, 25 of them just after a
new cell; at 150 ms at most 35. Files that are fetched ahead on this branch are not taken off.

## What is known about the 26

- No file wait, no new pipeline, no linked shader, the wasm memory did not grow. The used memory falls in most of them, as in most ordinary windows.
- For the WebGPU ones the renderer's longest frame around it was 15 to 70 ms, but for three on a scene just loaded or changed.
- The page was held, not only the picture: in one, 40 messages of the server came through in the window and 306 in the next, and the 5 s timer came up
  to 3.7 s late.
- Beside single ones: the page being closed (2), the window resized (2), the tab changed (4). Beside most of them: nothing.
- One player had seven in 13 minutes, another eight in 20 minutes. Two players in one place stopped one after the other (4.8 s, then 4.1 s), so
  it was not one message to both.
- The live build has no `long=`, so the engine's own share is not known either.

## Who can hold the page for more than a second without leaving a trace in our lines

Measured on 23 December outside the game, on a laptop busy with other work. "No" means: not for a second, by itself.

| candidate | can it? | from |
|---|---|---|
| the computer is short of memory or processor time | **yes** | work that took a thread 0.28 s of processor time took 1.1 s of the clock here; in one run a turn took 10 s |
| the computer sleeps | **yes** | by its nature; not measured |
| the engine's Lua, a major collection (generational mode, all in one frame) | **only with a big heap or a slow computer** | native, when the heap doubles: 0.24 s from 30 MB, 0.41 s from 60, 1.0 s from 120. The client's heap is probably near 40 MB (below) |
| JavaScript's collector | no | 96 MB of objects beside 384 MB of pieces: 0.28 s of processor time at most, for a turn with everything in it |
| a wasm function compiled late | no | all 71,620 functions pass the fast compiler; the slowest took 0.07 s |
| Chromium stores the engine's machine code | no | V8's source: another thread does it under a lock the page does not take once the game runs. Read, not measured |
| the save and its picture | no | online the engine refuses to save before it writes anything |
| a write to the page's storage | not known | the live build writes a few short values, on a player's action. Read, not measured |
| decoding a sound | not likely | the largest file is 0.57 MB (mp3) or 0.78 MB (wav). By size, not timed |
| reading back from the graphics card | WebGPU no, WebGL2 perhaps | asynchronous on WebGPU. On WebGL2 the page waits for the browser's graphics process; 8 of the 26 were there |

**The 26 do not look like Lua's collector.** A major collection comes when the heap has doubled, so in one session they should lie further and further apart and take about as long each time.
Live, one session had 4.8, 2.2, 1.8, 4.7 and 1.3 s within four minutes and then nothing for twelve. Four sessions of 44 to 66 minutes had no frame over 0.25 s in 278 to 467 windows without files.
Of 6,567 such windows 21 had 1 s or more and only 22 lay between 0.3 and 1 s: rare and long, not the tail of something regular.

**Lua's heap.** The young collections took 9.6 to 10.1 ms in the game (pass 332) and 10.9 ms on the host with 40 MB, which points to about 40 MB.
First readings in a game (build 60271e3a, two clients about five minutes in Seyda Neen): 29.0 and 38.9 MB. Over an hour: not known yet.

### Lua's modes compared

Lua 5.4.7, native, processor time, five minutes at 60 frames a second with made-up data: 30 people's pose samples, short-lived tables, and once the heap grows to more than double. ms.

| mode | from 30 MB: p99, longest | from 60 MB | from 120 MB | all of it, per second | highest heap (30 / 60 / 120) |
|---|---|---|---|---|---|
| generational, as now | 3.5, 242 | 1.4, 411 | 2.5, 994 to 1,096 | 16 to 29 | 101 / 201 / 400 MB |
| the same, young pass at 7 % | 2.9, 247 | 2.0, 427 | 3.0, 953 to 1,008 | 16 to 28 | 102 / 203 / 404 |
| generational, major only at eleven times the heap | 3.5, 69 | 1.4, 137 | 2.7, 273 to 300 | 15 to 23 | 84 / 167 / 332 |
| incremental, Lua's own numbers | 13.2, 110 | 9.9, 124 | 2.9, 229 to 251 | 25 to 35 | 103 / 204 / 416 |
| incremental, our extra step at 1 KB instead of 100 | 0.7, 75 | not read | 2.7, 229 | 15 to 19 | 158 / - / 544 |

- On a computer six times slower the longest frame of today's mode would be 1.5, 2.5 and 6 to 6.6 s, by plain multiplication.
- None of the settings tried keeps every step under 5 ms, the incremental ones included. Why is not looked into.
- The mode with the rare major one was the shortest and used no more memory here, but this load makes little old garbage. In a long session old garbage would stay until the heap is
  eleven times as big. That is not a setting for a device with 4 GB.
- So nothing is changed in the engine. What decides is `luaMb` from the game (OT3-2889 prints it) and `long=.../gc:` on the live page.

## Is it a computer short of memory?

**The live log cannot say.** Sessions of five minutes and more, 10 to 23 December: 8 with such a stop, 17 without.

| | with | without |
|---|---|---|
| minutes in play, median | 47 | 14 |
| JavaScript's memory, median | 420 MB | 426 MB |
| pictures a second, median | 60 | 55 |
| tier | 8 high | 15 high, 2 low |

- Who played longer had more chances of one; nothing else sets them apart. Each graphics card group has one to four sessions.
- `usedMb` is wrong in the live build (finding 424), so its `[mem] critical` lines say nothing: 23 of these 25 sessions have one. `tabMb` (9.4 to 14 GB) looks like the engine's 1.5 GB counted once for each thread.
- The computer's memory is in no line of a player in play. It is from now on: ` memGb=`, beside ` cores=`. Chromium only, a rounded figure.
- The page's own memory measurement, once a minute, makes the browser collect. The stops do not follow it: two of one session lie 13.9 s from a whole number of minutes on average; 15 would be chance.

**What the page holds that it need not**, after loading:

| what | bytes | from | state |
|---|---|---|---|
| a second copy of each picture, in the engine, after the graphics card has it | 12 and 14 MB | read in a game: two clients in Seyda Neen, build 60271e3a (OT3-2819) | small there. The notes had estimated 80 to 200 MB; a large town and an hour are not read yet. `?wgunref=1` would free them on WebGPU (OT3-1653), off |
| the engine's file package | 84 MB, now 19 (WebGPU) or 6 (WebGL2) | counted under node | mended, finding 1661; not in the live build |
| the table of characters (ICU) in the engine | 28.6 MB, about 2 used | file size | a cut file crashed the start; taken back |
| pieces of the game's files | up to 96, 192 or 384 MB by tier | the limit; full in most live sessions | needed: a smaller store means more reads, and reads are the larger group of stops |
| buffers of the file worker | about 22 MB at most, without reads under way | the code | small |
| the files twice on the disk, in the browser's cache and in our store | not measured | the code: no fetch sets a cache mode, the server allows a year | disk, not memory |

Nothing in this list is large, safe and still open, so nothing is changed for memory. The tours of 24 December read the pictures and Lua's heap over a longer time.

## Fix (OT3-3073, page only)

The telemetry line of such a window has `still=`: the length, the engine's share, whether the page's timers stood too, the game's window and the focus, the
kind of the last input, and in Chromium the script or dialog the browser holds responsible. How to read it: `docs/PLAYTEST-OPS.md`, "What was a stop of a second or
more?". Never a typed letter, a name or an address. Nothing on the screen.

## Would 10 s be safe instead of 20 for a card that hangs without a word (1319)?

Nothing in the logs speaks against it, but they do not measure it. The longest stop without a file in which the page was free enough for its timer to come round on
time was 2.8 s, the longest without a file at all 4.8 s. How long one frame of the card took was never written down. `gpuWait=` writes it from now on (from 2 s).
Until it has been read from real players the limit stays at 20 s: no silent hang has been seen live, and a wrong reload costs the player more than ten seconds.

## Proof

`server/test/still1980.test.ts`: the recorder on a simulated clock, and that the page feeds it. `memGb=`: the same file.
Not run in a browser.
