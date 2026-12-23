# 1349: with little memory the start still read the content files back from the disk, each pushed out just before its turn

- **Where:** `play/streamfs.js`, `preload()`.
- **What:** finding 925 gives a low-memory start room for the content files (47 pieces of 2 MB here) and 24 more. The content files arrive
  first, so they were the oldest pieces in memory. Before the engine turns to them it reads the archives' directories and a film, 9 pieces:
  one more than there was room for. The first piece of Morrowind.esm went; reading it back pushed out the second, and so on.
- **Measured** in Firefox 162 with `tier=low`, the title menu of single player, reads before the first picture, one run each:

  | visit | before | now |
  |---|---|---|
  | first | 6 content pieces, 47 of the archives | 0 and 47 |
  | second, everything stored | 47 content pieces, 47 of the archives | 0 and 47 |

  - The 47 took 2.4 s here. Times before and after are not compared: the machine was busier in the runs before.
- **Who:** phones, tablets and small laptops, at every start. **Severity:** medium.
- **Fix (OT3-2918, page only):** when the start's download is complete the content files count as the most recently used. The other
  pieces go first. No more memory than before.
- **Proof:** a new case in `streamfs-startkeep.test.ts`: with 9 and with 20 other pieces read first, 59 reads before, 9 now.
- **The two slow starts on such devices in the live log** (41 s and 20 s) had two causes, and both fixes wait for the release:
  - 925: the pieces were not in memory any more.
  - 667: the read-ahead downloaded the next piece although it was on the device, and the game waited for that. It fits the
    slower start: its content pieces took 0.9 s again and again, a steady line's time for 2 MB, while everything else in those 41 s
    took under 5 s together. The log does not say it outright; from finding 1769 on it does.
- **Left:** the 47 pieces of the archives are still read one at a time from the device's own disk. That needs more memory or smaller
  pieces during the start (finding 1663 reads smaller ones, but only once the game runs).
