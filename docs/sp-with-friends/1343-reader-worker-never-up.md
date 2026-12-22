# 1343: a reader worker that never came up cost 4 s for every file, for the whole session

**Status:** fixed on the branch (page only, no engine rebake), not deployed. OT3-2596.

- **Where:** `play/streamfs.js`, the start of the worker that reads the hosted game files.
- **What a player would see:** the loading screen waits its full three minutes for the download, and then the game stands still for 4 s at every
  file that is not in memory yet.
- **Who:** anybody whose browser does not start that worker. **Found by reading the code. Nobody has been seen with it:** the page did not
  report it. The related fault in the engine's own workers was measured in Chromium (finding 1393). In Firefox 162, 150 test pages started all
  their workers.
- **Severity:** medium (rare or never, but the session cannot be played).

## Cause

The worker was made once and nobody checked that it came up. A read it did not pick up was done by the page after 4 s, and the next read
waited 4 s for the same worker again.

## Fix

- The worker says in the shared counters that it is up.
- If it has not after 5 s in which the page was free, or if it reports an error first, it is ended and made once more. The second one is told
  everything the first was told: the player's own files, the download, the lists.
- With no worker up, the page waits 4 s once. After that it reads by itself at once, with the worker's four attempts.
- If the second does not come up in 5 s either, the loading screen stops waiting for the download. The second is not ended: if it is only
  slow, it is used from the moment it is up.

**What remains:** files from the player's own disk can only be read by the worker. If both starts fail, that way of playing still fails.

The telemetry line now has `sfsWorkerStarts=2 sfsPageReads=n` when this happens, so the live logs will show whether it does.

## Tried in real browsers

A small page with 2 MB pieces from this machine, 9 reads, workers given an empty script so that they never come up (Firefox 162 and Chromium
gave the same picture; Firefox shown):

| | reads after the first | the download at the start |
|---|---|---|
| before, no worker | 4.1 to 4.3 s each | waited for its whole limit (1 minute on this page) |
| now, no worker | 0.06 to 0.8 s, done by the page | given up after 16 s |
| now, only the first fails | 0.04 to 0.4 s | finished by the second worker |
| now, a healthy worker | as before, one start | finished |

Firefox does not start even a healthy worker while the page is blocked. That is why only time in which the page is free counts.

Test: `streamfs-workerstart.test.ts`, with a stand-in for the worker and a simulated clock. The game itself has not been run with a worker that fails.
