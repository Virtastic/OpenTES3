# Loading: the game archives in the order a player meets them (pass 323)

OT3-1065, notes only. **Priority P1.** No engine or page code for the reader itself. Needs one word from the maintainer
([`DECISIONS-PENDING.md`](DECISIONS-PENDING.md) row 66). Draft tool: `~/opentes3-work/gfx-diffs-combined/reorder/reorder-bsa.mjs`.

## What we have now

The browser reads `Morrowind.bsa`, `Tribunal.bsa`, `Bloodmoon.bsa` and our own `openmw-web-assets.bsa` in pieces of 2 MB
(`play/streamfs.js`, `CHUNK`). The files inside lie in the order of their name's hash, so the files of one place are spread over the
whole archive. Half of all files the game asks for are under 11 KB, 95% under 60 KB; for each the game waits for 2 MB.

Live, 216 hours to 2026-12-22, hotfix 13, telemetry of 45 sessions, 9.7 visible hours (**measured**): the game stood still for reads for
**448 s, 46 s in every hour played**, in 6,859 reads.

| when | blocked | share | per read |
|---|---|---|---|
| same place, one or two reads in 5 s: something new comes into view | 212 s | 47% | 115 ms |
| same place, three or more | 90 s | 20% | |
| the cell changed, ten or more reads | 107 s | 24% | 36 ms, worst window 29.6 s |
| the cell changed, fewer | 39 s | 9% | |

## The improvement

Write the same files, byte for byte, in another order: the prison ship; then each of 17 towns with its rooms and what is seen from it (Seyda
Neen, Balmora, Vivec, Ald-ruhn, ...); then the land between; last what no place uses. Only the offsets in the directory change. The engine
reads offsets, not order (`components/bsa/bsafile.cpp`), so nothing else changes.

**Computed** from the retail data, pieces of 2 MB for the nine cells round the player and the view to 4 cells:

| place | files | their size | pieces now | pieces after |
|---|---|---|---|---|
| prison ship | 261 | 7.8 MB | 58 | **7** |
| ship, then Seyda Neen | 1,283 | 33 MB | 127 | **27** |
| Balmora alone | 1,505 | 39 MB | 134 | 40 |
| Vivec alone | 1,309 | 40 MB | 129 | 52 |
| Sadrith Mora alone | 1,280 | 30 MB | 118 | 73 |
| all 17 towns and their rooms, in one tour | | | 195 (390 MB) | 84 (168 MB) |

**Measured** on the laptop: headless Chromium, the real `streamfs.js` of this branch with its prefetch, a shaped local server, 100 ms round trip,
2 ms of engine work a file, an empty store. Seconds until the last file is in:

| line | ship | Seyda Neen | Balmora | all three |
|---|---|---|---|---|
| 10 Mbit/s | 97 -> **5.5** | 116 -> **33** | 33 -> 23 | 246 -> 61 |
| 50 Mbit/s | 19.4 -> **1.5** | 24.9 -> **6.8** | 7.3 -> 5.0 | 51.6 -> 13.2 |
| 100 Mbit/s | 9.8 -> **1.0** | 12.1 -> **4.1** | 4.9 -> 3.0 | 26.8 -> 8.1 |
| 200 Mbit/s | 5.5 -> **0.9** | 7.0 -> **2.6** | 2.7 -> 1.9 | 15.3 -> 5.4 |

Not in the bench: TCP slow start (it favours fewer pieces), HTTP/2, other downloads of the boot, the engine's own work.

**What gets worse.** Today the first load happens to bring in most of the archive, so later towns find their pieces already there. Afterwards each
town brings its own. Straight from Seyda Neen to Vivec at 50 Mbit/s that load takes 7.7 s, not 4.3 s (measured); the whole trip is still 16 s, not
48 s. On foot from Seyda Neen to Ald-ruhn: 148 pieces now, 124 of them at the start; after, 65, at most 16 new in one cell step (computed). The
cell prefetch has the time to fetch those; it must stay on.

## The new character's download

`play/index.html` fetches a fixed list before a new character's start (OT3-1683): 77 archive pieces, 154 MB. In the new order the ship needs 7: pieces 0-2
of Morrowind, 0 of Tribunal and Bloodmoon, 0-1 of our pack. **At 50 Mbit/s 154 MB is 25 s, 14 MB is 2.3 s (computed).** The boot reads some files that no cell
names (menus, the base skeletons, sky). Record them with s1683 on the re-ordered archives and put them first in the tool's order. **The old list
must not ship with the new archives**: it would download 154 MB of mostly wrong pieces. `server/test/bootsetstale.test.ts` checks the stamp.

## How to ship it, and three traps

1. Run the tool on the server's Data Files into a new folder (3 s of work; it reads every file back and compares). Our own pack: call the same order
   from `wasm-build/build-assetpack.py`'s step, so every new pack is in order.
2. **Only together with an engine release.** A page that is open during the swap has the old directory in memory and would read the new file at old
   offsets: wrong meshes, no error. The engine pin makes such a page reload. Better, and useful for every later data change: the gateway answers 412
   when a request's `?v=` is not the file's own (`server/src/net/mwdata-routes.ts` ignores it today).
3. **Keep the upload check on the genuine files.** `vanilla-manifest.json` is the list of hashes a player's upload is compared with, built from the
   server's own copy when it is missing. Built from re-ordered archives it would refuse every genuine `.bsa`. Keep the originals, and build it from them.
4. Replace by rename, so the folder's time changes; `?v=` then changes by itself (size and time of the file).

Players' stored pieces of the old archives become useless once: one more download, a smaller one. The sim peer may keep the original files.
Single player from the player's own folder is not affected.

**Licence.** `docs/LEGAL.md` keeps "upscaled or repacked textures" as bring-your-own, permanently. Here no file is changed, only its place in the
container, and it goes to the same signed-in owners as today. Whether "repacked" covers that is the maintainer's to say: row 66 asks.
Our own pack needs no such question and can go first: 18 pieces of the list become 2.

**Cost:** 0 ms, 0 MB. **Effort:** half a day, a recording run, a release. **Risk:** medium at the swap (the traps), low after. **Rollback:** the old files back, with their
times changed.

## What to do about the waiting, in order

| # | step | acts on | state |
|---|---|---|---|
| 1 | what the branch already has: textures of every model named, people's clothes, no piece fetched twice, cut-off pieces kept (OT3-1921, 1922, 1677, 2020, 2021) | about a third of slow archive reads were people's parts, which nothing named (62 of the loading ones, 21 in play) | landed, not live |
| 2 | voices and music never block (OT3-1124, 1657) | 70 s of the named waits | landed on `ot3-fan-b2-gfxlight`, not live |
| 3 | **this note** (OT3-2208) | both halves of the table above: fewer pieces to wait for, and a neighbour's file is already here | tool written, row 66 |
| 4 | **ask for the needed bytes first** (below; OT3-2209) | the 47%: single reads; slow lines most | **done, not run in the game** (`?bites=0` = off; `docs/sp-with-friends/1215-waits-for-two-megabytes.md`) |
| 5 | parse people's clothes ahead on the preload thread (upstream !5772, [`upstream-rendering-since-fork.md`](upstream-rendering-since-fork.md)) | the engine's own work at a cell change | port |
| 6 | count every wait (OT3-2210) | the next ranking | below |

### Step 4: ask for the needed bytes first (P1 since pass 324, page only)

**Landed as finding 1215, rebuilt from this draft:** the draft could put two versions of a file into one piece. What follows describes the draft.

**Drafted and measured on the bench (pass 324): `~/opentes3-work/gfx-diffs-combined/sfs-bytes-first.diff`, OT3-2209.** The worker asks for the piece from the needed byte on and then for its front; the game goes on
when its bytes are there, and the rest of the piece still arrives and is kept. At most two unfinished pieces at a time (`?sfsfirst=N`, 0 = off). Chromium 159, 60 ms round trip, a loaded laptop, the retail files, **not the game**:

| line | walking: the middle wait | walking: all waits | loading a place (300 files) |
|---|---|---|---|
| 2.5 Mbit/s | 6.8 -> 7.1 s | 166 -> 137 s | not run |
| 10 Mbit/s | 1.80 -> **0.11 s** | 51-54 -> 19 s | 57 -> 56-60 s |
| 50 Mbit/s | 0.44 -> **0.07 s** | 13.4-14.8 -> 1.7-3.2 s | 14-16 -> 11.5-13 s |
| 200 Mbit/s | 0.20 -> **0.08 s** | - | 6.0-6.4 -> 5.2-5.7 s |

(10 and 200 Mbit/s were measured with two benches running at once.) So a step into something new gets short, a loading screen stays as it is, and on a very slow line only the sum gets better. Tests: 19 files of the page's reader pass on
`2b26fc11b` (120 tests), among them the new `streamfs-needfirst.test.ts` (11). The first version of the draft would have undone finding 1210 (a page that goes away gives its memory back at once): its pieces lay in shared memory, which cannot be given back. Each finished piece is now copied into memory of its own, one copy, as before; `leftpage1210.test.ts` fails without that. Not run: Firefox, `sp-gate`, the game itself. The original plan follows.


A blocked read waits for the whole piece although it needs 11 KB of it. In the same session a voice file (21 KB) took 0.36-0.66 s and an
archive piece 0.45-1.7 s (measured), so 0.1-0.5 s of a typical wait, and over 1 s on a slow line, is the rest of the piece.

- The worker asks for `[needed offset, end of piece)` and then `[start of piece, needed offset)`, and writes what arrives into the shared buffer with a
  progress count; the page returns as soon as its range is covered. The piece is stored when whole, as today.
- A background fetch gives way after 1.5 s when the game waits. Since cut-off pieces are kept (finding 668) that can be 0.25 s.
- A smaller fixed window (256 KB) instead would be worse: a loading screen reads 800 files and would pay a round trip for most.
- Risk: the shared buffer is reused by the next read, so a piece still arriving needs its own. Gate: `streamfs` tests, and the bench above with single reads.

### Step 6: count every wait (P2, one line)

The page names at most 30 slow reads a page and none under 300 ms (`play/index.html`, `__omwSlowRead`). 11 sessions ran into the 30, mostly while loading, so
every ranking made from those lines is cut short, ours of pass 322 too. Instead: one summary a minute, wait time by kind (voice, music, texture, mesh, ...), no limit.

## Checked and rejected

- **"The first read is slow because the connection went to sleep."** No: single reads wait 293, 257, 281 and 307 ms (median) after 0-1, 2-5, 6-23 and 24+ quiet windows.
- **"The browser's store is slow to open a file."** Not here: 12 ms median, 128 ms at most, in Chromium on this laptop. Windows was not measured.
- **One archive per region.** The same files would be stored several times, and the engine would have to search more archives.
