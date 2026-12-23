# 1769: The log did not say which file the game stood still for

- **Where:** `play/streamfs.js` (`noteWait`, `stops`, `waits`), `play/index.html` (WAITS, the telemetry line), `server/src/net/http.ts`
  (`observeClientFileWaits`), `server/src/metrics.ts`.
- **What:** the telemetry had the sum of the waiting (`sfsStallMs`) and no file. Two tombs stood still for 3.5 s and 1.2 s on the live
  server (13 to 22 December) and the cause could only be guessed (findings 1766 to 1768). `[sfs] slow read` stops at 30 a page and has no moment.
- **Who:** us. Players see nothing of it. **Severity:** low.
- **Fix (OT3-2889):** a stop is all reads within one frame, 0.3 s or more together. Each telemetry line has the count, the sum and the three
  longest: moment, ms, reads, whether the piece had been asked for early, line or device, and the file's path in the game's data. The start,
  the loading screen and the play each have a sum by kind of file. How to read it: `docs/PLAYTEST-OPS.md`, "Which file did the game stand still for?".
- **Never anything of the player's:** a file from the player's own disk, or from an address with a signature, is written as `own`. A name is lower
  case, one word, 64 characters at most. The server keeps only the kind of file in its metrics, from a closed list.
- **Bounds:** three names a window, about 300 characters at most in a line the server cuts at 2,000. Naming a file reads nothing.
- **Limits:** a stop names its longest read, not all of them. An archive is named itself until a prefetch has read its directory. `net` also
  counts a read whose store was too slow, so that the line was asked as well. Stops are told online only; the sums also in single player.
- **Proof:** `filestops1769.test.ts` runs the real `streamfs.js` and the page's block, and gives the server the lines they wrote. Not run in a
  browser. **Page and server.** The live build does not have it.

## Creatures that a journal or dialogue script brings: counted, not mended

Finding 932 left out scripts that are on nothing in a cell. Counted on the three retail content files, for scripts and dialogue results that
place an actor by name:

| Started by | Brings | Own files, pieces of 2 MB | How often |
|---|---|---|---|
| the Tribunal start script | the Dark Brotherhood assassins | up to 8 | already named when the rest window opens (`waitdialog.cpp`) |
| the dialogue "orders" (`Sleepers`) | an ash zombie, on waking in Balmora, Ald'ruhn or Vivec | 3 | once a dream |
| dialogue "Hunter's plan", the werewolf change | the four werewolves of the Wild Hunt | 3, the same for all | once a game |
| an item in the pack (`totemscript`) | one to three bears | 4 | one quest |
| a dialogue result | an ancestor ghost (Tashpi Ashibael, Maar Gan) | 4 | once |
| dialogue results | Rerlas Mon's rats and scribs (Mournhold) | 3 to 6 | one conversation |

Three more scripts place somebody (`ringDrarelSummoning`, `ThiefTraderScript`, `dbattackscriptOld`) and nothing in the three files starts them.

**Decision: no mend.** Each is one short moment in a game, 3 to 6 pieces at most, and some of those pieces are in memory already. Naming them early
needs a new reading of dialogue results in the engine, two days before the release. The sixth-house wake-up is the one to look at first:
if `stops=` shows an ash zombie's files on 26 December, add it to the list the rest window already names. The pieces are counted from the files, not timed.
