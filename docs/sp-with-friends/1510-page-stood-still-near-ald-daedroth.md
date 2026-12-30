# 1510: the page stood still twice near Ald Daedroth, and nothing was kept that says why

- **Where:** unknown. One browser of the quest matrix (`b2_ahemmusasafe`, stage 40, fa9f1157, WebGPU, tier low, its eighth
  plan), 2026-12-23. The row said "Runtime.evaluate: no answer from the browser in 300s (page navigating or dead)".
- **What the player sees:** the picture stands still for most of a minute, the connection is lost and comes back, and soon
  after it stands still again.
- **Severity:** high if players meet it. Seen once; the same plan passed in 22 s for the step on its retry.
- **Status:** cause open. The harness keeps the evidence from now on (OT3-2708).

## What is known (times of the run, UTC)

| time | what | from |
|---|---|---|
| 01:40:42 | the character stands outdoors at 11,20 | server log |
| 01:40:43 | the step begins: 8 s of waiting, then through the nearest door and back | the row's step times |
| 01:41:56.3 | a new connection of a client that was in the world; 1.5 s later this client restores itself after a rejoin | server log, page log |
| 01:41:58.6 | loads "Ald Daedroth, Outer Shrine" in 90 ms, no wait for files | page log |
| 01:41:59.7 | the last line with a time | page log |
| about 01:42:01 | the first question that is never answered | the harness's waiting time, 42.2 s, before it killed the tab |
| 01:42:44.7 | the tab is gone | server log |

- The 300 s were not the page's: they are the next question to a tab the harness had killed already.
- The first stop is **inferred** from the rejoin and from the 73 s a step of 10 s had taken by then. It ended by itself, so it
  was no deadlock for good. Whether the second would have ended nobody knows.
- It is not finding 1398 as far as the log goes: its flood of "not a number" lines is not among the last lines.
- The other five browsers of the same machine played on in those minutes, so it was neither the machine nor the server.

## Candidates, none proved

- **A file the game waits for.** `play/streamfs.js` `fetchChunkSync` holds the main thread until the piece is here, 70 s at
  most, and says so only afterwards. It is the one wait read so far that is this long, silent and ends by itself. Against it:
  the files come from the same machine, and the room before it loaded without a wait.
- **The GPU process** busy or stuck, with the page inside a call to it.
- **A loop** in the engine or in Lua that ends late.
- Read and not suspected: the wait for the physics threads (`mtphysics.cpp` `waitForWorkers`), which would not end by itself.

## What the harness does now

- Before it kills a stuck tab it notes which threads of that Chrome worked in one second (and the GPU's engines), ends the script that
  holds the page, and asks the page which file it was reading, its last long reads, the cell and the heap
  (`wasm-build/stall-evidence.mjs`). No answer after that means that the page was inside a browser call. Tried on a real
  Chrome with an endless loop in JavaScript and in wasm: both end, and the page answers.
- **Since 24 December (OT3-2708) it also asks what needs no answer from the page**, 12 s at most: the script the main thread is in (V8's own
  profiler, which a trace starts by an interrupt, with the engine's function names), the same for every worker that is busy, the tasks of the GPU
  process, the file worker's open requests (asked on its own thread), the memory of page and GPU process. "No script was seen running" means inside a
  browser call. In the quest matrix a question open for 12 s asks this without touching the page, so a stop that ends by itself is caught too; once
  a minute, six times a browser, in the client's log. Elsewhere `HARNESS_STALL_LOOK_MS=12000`. Read in Chromium's and V8's source, **not tried on a real Chrome**.
- A killed tab is not asked again; the quest matrix keeps the evidence in the row and gives that browser up.
- `StreamFS.stats().reading` names the piece the game waits for (`play/streamfs.js`).
- Tests: `harness-stall.test.ts`, `harness-hangbound.test.ts`, `qm-crew.test.ts`. Not run in the harness itself yet.

## Do the mends since then explain it? (read 24 December)

The build was fa9f1157. None is proved, two could have been it, and both are mended:

| mend | could it be this? |
|---|---|
| [1514](1514-stopped-file-worker-costs-four-seconds-a-piece.md) (OT3-2737), a stopped file worker costs 4 s a piece | **fits best**: silent, ends by itself, comes again with the next new files; 13 and 11 pieces would do. The page names a read of 0.3 s and more, thirty times a page: by the eighth plan these may have been used up. Why the worker should have stopped nobody knows |
| [1664](1664-the-games-reads-waited-for-the-disk-to-confirm-each-stored-piece.md) (OT3-2896) and [1342](1342-reads-wait-for-the-disk.md) (OT3-2574), reads behind the disk | possible on a very busy disk: up to 1.1 s a flush and 5.6 s a close were measured, so a minute needs a dozen of the worst in a row |
| [2213](2213-the-simulator-stood-still-for-a-minute.md) (OT3-3438), the simulator stood still for 67 s | no: a browser never waits for the walking map, and the fault came a day later (097f42964) |
| 2084 to 2087 (OT3-3182), the memory runs out | no: such a page dies and does not go on |
| OT3-1526, OT3-3253, the local map and the border in steps | no: parts of a second |

**A run must show:** the matrix with `b2_ahemmusasafe` and its neighbours in one browser. Without a line "no answer from the page for 12 s" in some
hundred plans this can be closed; with one, the line names the place.
