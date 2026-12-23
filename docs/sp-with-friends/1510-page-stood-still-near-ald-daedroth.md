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
- A killed tab is not asked again; the quest matrix keeps the evidence in the row and gives that browser up.
- `StreamFS.stats().reading` names the piece the game waits for (`play/streamfs.js`).
- Tests: `harness-stall.test.ts`, `harness-hangbound.test.ts`, `qm-crew.test.ts`. Not run in the harness itself yet.
