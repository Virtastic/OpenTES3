# Loading: the game archives in the order a player meets them (pass 323; built 2026-12-22)

OT3-1065, OT3-2208. **Priority P1. Built and tested, not run in the game, off until its files are put on the server.** The three retail
archives need one word from the maintainer ([`DECISIONS-PENDING.md`](DECISIONS-PENDING.md) row 66, the question at the end); our own pack does not.
How to make them, swap them in and go back: [`../PLAY-ORDER.md`](../PLAY-ORDER.md).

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

`server/tools/play-order.mjs` writes the same files, byte for byte, in another order: what every start reads; the ship; Seyda Neen, its rooms and
what is seen from it; the menus of character creation, bad weather, spells, item pictures; Balmora; 15 other towns; the land between, outwards from
Seyda Neen; last what no place uses. Only the offsets in the directory change. The engine reads offsets, not order
(`components/bsa/bsafile.cpp`), so nothing else changes.

**Computed** from the retail data, pieces of 2 MB, all four archives, view of 4 cells:

| what | pieces now | pieces after |
|---|---|---|
| a new character's start and the ship | 79 | **14** |
| a returning character's start | 43 | **12** |
| start, ship, Seyda Neen, character creation | 150 | **42** |
| all that and Balmora | 169 | **55** |
| Seyda Neen alone | 125 | 29 |
| Balmora alone | 138 | 48 |
| Vivec alone | 134 | 62 |
| Sadrith Mora alone | 122 | 85 |
| only our own pack in play order: start, ship | 79 | 63 |
| only our own pack: all up to Balmora (without character creation) | 167 | 133 |

**Proven:** all 17,111 files of the four archives are the originals', compared by the tool, by its separate `check`, and by a second reader in
`playorder.test.ts`. Every one of the 77 pieces the last recorded start read (OT3-1683) is explained by the new order's first files.

**Measured** 2026-12-22 on the laptop, busy with other work: headless Chromium, the real `streamfs.js` with OT3-2209 in it, the gateway's own file route behind a
shaped line, an empty store. 160 visits; the middle of 2 visits (10 Mbit/s) or 3. Seconds until the last file of the place is in, today -> play order:

| line, round trip | on the ship | Seyda Neen loaded | then straight to Vivec | sent, whole visit | a returning player, up to Seyda Neen |
|---|---|---|---|---|---|
| 10 Mbit/s, 20 ms | 133 -> **26** | 250 -> **61** | 10 -> 21 | 351 -> 173 MB | 12.5 -> 5.9 |
| 10 Mbit/s, 80 ms | 138 -> **26** | 250 -> **60** | 11 -> 19 | 348 -> 170 MB | 6.3 -> 5.2 |
| 50 Mbit/s, 20 ms | 30 -> **7.4** | 54 -> **15** | 2.5 -> 3.8 | 352 -> 173 MB | 6.2 -> 5.1 |
| 50 Mbit/s, 80 ms | 30 -> **7.3** | 53 -> **15** | 2.6 -> 3.3 | 353 -> 171 MB | 7.2 -> 5.6 |
| 200 Mbit/s, 20 ms | 13 -> **5.6** | 24 -> **9.9** | 1.5 -> 1.9 | 374 -> 178 MB | 7.5 -> 5.3 |
| 200 Mbit/s, 80 ms | 12 -> **4.1** | 21 -> **8.0** | 1.6 -> 2.3 | 361 -> 173 MB | 5.8 -> 5.0 |

- About a quarter of the time on 10 and 50 Mbit/s, two fifths on 200, where the laptop's own work counts more.
- **The first visit after the swap** loads like a new one: 62, 16 and 8 to 9 s. A returning player pays that once.
- **With the old reader (`?bites=0`)** the loads take the same time: 60 to 62, 15 and 8 to 9 s. The gain is the order's; small bites are for single reads.
- **Running on to Balmora on 10 Mbit/s:** at 20 s a cell (a new character needs about 30) the game waits 0.1 s in all in either order (3 visits each).
  At 5 s a cell, faster than anybody runs, it is 3 to 4 s today and 25 to 29 s in play order (30 to 33 with the old reader): the next pieces are not here yet.
- A checksum over every 997th byte of each file read was the same in all 160 visits. (That no file changed is proven in full above.)

The bench counts 2 ms of engine work a file. The 12.5 s in the first row is one run of 6 s and one of 19 s.
Not in it: TCP slow start (it favours fewer pieces), HTTP/2, the engine, its download, the `.esm` files, sounds and films, which stay as they are. So the
whole wait of a new player shrinks by less than these figures.

**What gets worse.** Today the first load happens to bring in most of the archive, so later towns find their pieces already there. Afterwards each
town brings its own: straight to Vivec takes 19 to 21 s, not 10 to 11, on 10 Mbit/s, and under a second and a half more on 50. The whole trip is still far shorter. The cell prefetch must stay on.

## The list of first pieces

`play/index.html` fetches a fixed list before the start (OT3-1683): 77 archive pieces, 154 MB for a new character. That list is right for one order only.
So each re-ordered archive brings its own (14 pieces for a new character, 12 for one who returns), and the page's list stays for the originals.
The start's files come from a rule in the tool until s1683 has recorded them by name (it now prints them); the recording goes into
`server/tools/play-order-boot.txt`.

## Old and new bytes never mix

- **Each new file has a name of its own**, with ten letters of its hash: `Morrowind.72o7s366da.bsa`. The manifest names it beside the original. A page that is
  open during the swap goes on with the original; a page opened later uses the new one. No page has to be thrown out, and the engine pin is not needed for it.
- **The trap the first version of this note missed: our own pack is served without any version**, and the re-ordered one has the same length.
  Put in the old one's place, stored old pieces would be read as new ones: wrong meshes, no error. So the pack too gets a name of its own, told to
  the page by a small file beside it.
- **The originals stay.** The sim peer and the upload check (`vanilla-manifest.json`) go on reading them.
- A file that is cut off, or made from another original, is not handed out; players get the original.
- **Going back:** take the two small list files away. The next page that opens reads the originals.
- **What a returning player downloads again** (computed): what the places they visit need, once: Seyda Neen 68 MB, Balmora 106, Vivec 134, Ald-ruhn 136, Sadrith Mora
  180. A new device needs 274 to 306 MB for the same today. The stored pieces of the old order are deleted at that start.
- Single player from the player's own folder is not affected. With `[content] dataOrigin` (a bucket) the play order is off.

**Cost:** 0 ms, 0 MB in the browser; 0.6 GB of disk on the server. **Needs:** page and server, no engine build; the re-ordered files are copied to the server
apart from the images. **Not run:** the game itself on the new files (the harness can: `PLAY-ORDER.md` section 3), Firefox.

## The question for the maintainer (row 66)

May the server keep a second copy of `Morrowind.bsa`, `Tribunal.bsa` and `Bloodmoon.bsa` with the same files in another order, and send that copy to
players instead? **Recommended: yes.** For: no file is changed, it goes only to accounts that passed the ownership check, exactly as today, and it is
never in git or in an image. Against: `docs/LEGAL.md` section 7 keeps "upscaled or repacked textures" as bring-your-own for good, and "repacked" can be
read to mean this; and section 2 says that serving the server's own copy at all still waits for a lawyer's review. If yes, section 2 gets one sentence:
"The hosted copy of the three archives may be stored with its files in another order; every file inside is byte for byte the original, the originals are
kept for the ownership check, and it is sent only to accounts that passed that check." If no, only our own pack ships in play order.

## What to do about the waiting, in order

| # | step | acts on | state |
|---|---|---|---|
| 1 | what the branch already has: textures of every model named, people's clothes, no piece fetched twice, cut-off pieces kept (OT3-1921, 1922, 1677, 2020, 2021) | about a third of slow archive reads were people's parts, which nothing named (62 of the loading ones, 21 in play) | landed, not live |
| 2 | voices and music never block (OT3-1124, 1657) | 70 s of the named waits | landed on `ot3-fan-b2-gfxlight`, not live |
| 3 | **this note** (OT3-2208) | both halves of the table above: fewer pieces to wait for, and a neighbour's file is already here | **built, not run in the game**; row 66 |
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

**Built (OT3-2210, page only, not run in a game):** `sfsWaited=` on the telemetry line, each 5 s, by kind of file, no limit; how to rank from it is in
`docs/PLAYTEST-OPS.md`. What follows is the plan.

The page names at most 30 slow reads a page and none under 300 ms (`play/index.html`, `__omwSlowRead`). 11 sessions ran into the 30, mostly while loading, so
every ranking made from those lines is cut short, ours of pass 322 too. Instead: one summary a minute, wait time by kind (voice, music, texture, mesh, ...), no limit.

## Checked and rejected

- **"The first read is slow because the connection went to sleep."** No: single reads wait 293, 257, 281 and 307 ms (median) after 0-1, 2-5, 6-23 and 24+ quiet windows.
- **"The browser's store is slow to open a file."** Not here: 12 ms median, 128 ms at most, in Chromium on this laptop. Windows was not measured.
- **One archive per region.** The same files would be stored several times, and the engine would have to search more archives.
