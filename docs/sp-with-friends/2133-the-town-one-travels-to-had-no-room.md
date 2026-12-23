# 2133: the town one travels to came in whole pieces after all, once the strider's list was open

- **Where:** `play/streamfs.js`, `nearRoom` and `fetchRun` in the worker. Page only. **Ticket:** OT3-3252. Belongs to [2074](2074-a-house-entered-before-its-files.md),
  which is not in the live build; so neither is this.
- **What the player sees:** the loading screen of a first trip stands long on a line of 25 Mbit/s or less, longer than if the list had asked for nothing.
- **Who:** whoever picks a town in a strider's, boat's or guide's list within a few seconds, with nothing of it here. **Severity:** high.
- **Cause, two things:**
  1. The exact bytes of places may take 24 MB of the worker's memory. A run takes its room when it is put in line, not when it arrives. The towns on the list
     took all of it at once, 13 to 15 MB each, and the one that was then chosen found none left: its rest was read in pieces of 2 MB.
  2. A run for a place further on gives way to the place being entered, but it kept its share of what may be on the line at once.
- **Fix (OT3-3252):** a place that is entered takes the room of those that are only near: first runs that have not begun, then what has come.
  Never the room of a place being entered. The places that lose theirs come in pieces, as before 2074. A run that waits gives its share of the line back.
- **Off:** with 2074 (`?exact=0`, the file `exact-off`).
- **Found by:** the review of 2074, on made-up houses that share no file (twelve doors, 5 Mbit/s: 170 s before, 8.3 after).

## Measured

The worker's own code on a simulated line, an empty store, the real places of the files. Seconds until the game has read everything (reads that came in a piece). One run each. Only
the line is in it. The list or the doors were named 3 s before.

| | line | nothing named | before | after |
|---|---|---|---|---|
| list of Balmora, Vivec, Suran, Gnisis; to Balmora, the first | 5 Mbit/s | 25.0 | 63.3 (206) | 22.1 (0) |
| | 25 Mbit/s | 5.1 | 8.7 (135) | 2.2 (0) |
| | 100 Mbit/s | 1.7 | 0.3 (0) | 0.3 (0) |
| the same list; to Gnisis, the last | 5 Mbit/s | 22.5 | 132.3 (175) | 22.0 (0) |
| | 25 Mbit/s | 4.7 | 29.9 (315) | 3.7 (0) |
| | 100 Mbit/s | 1.6 | 0.6 (0) | 0.6 (0) |
| twelve houses of Balmora; into the outfitter's | 5 Mbit/s | 5.4 | 4.5 (0) | 4.4 (0) |
| | 25 Mbit/s | 1.1 | 0.4 (0) | 0.4 (0) |

So a real street was not hit: its houses share most of their files, and all twelve found room. The list of towns was.

- **Proof:** `server/test/door2074.test.ts` (twelve made-up houses; at 5 Mbit/s it fails on the old code). Not run in a browser.
