# The hosted archives in play order: how to make them, swap them in and go back (OT3-2208)

The browser reads the four archives (`Morrowind.bsa`, `Tribunal.bsa`, `Bloodmoon.bsa` and our own `openmw-web-assets.bsa`) in
pieces of 2 MB. This writes the same files into them in the order a player meets them, so a new player's start needs 14 pieces, not
77. No file inside is changed. Why, and the numbers: `docs/graphics-overhaul/loading-archive-order.md`.

**Decided 2026-12-24: build and measure, not shipped before the legal review of `docs/LEGAL.md`** (row 66, DECISIONS-V2). Our own pack needs none.

**Measure again before the swap.** The numbers are of 22 December, when the page waited for whole pieces. Since then it fetches only the bytes
a start reads from the originals (finding 1930, `OMW_START_BYTES`), so the originals start faster than they did then. A re-ordered archive is
exactly as long as the original, and the page uses the pieces it brings, never those byte places.

## 1. Record what a start reads (once per engine that changes the start)

`SCENARIOS=s1683` on the usual harness, `OMW_BOOTSET_OUT=<file>`. It plays a new game cold to the Seyda Neen dock and prints the
files read inside the archives (`[bootset:names]`; `names` in the JSON). Put them, one a line, into `server/tools/play-order-boot.txt`. It
works the same with old and new archives. Until then the tool's own rules decide (menus, sky, water, skeletons): they explain
every one of the 77 pieces the last recorded start read.

The rest of the order is computed from the game's own data: the ship; Seyda Neen, its rooms and what is seen from it; the menus of
character creation, bad weather, spell effects, item pictures; Balmora; the 15 other towns; the land between, outwards from Seyda Neen;
last what nothing in the world uses.

## 2. Make and check them (on the laptop, half a minute)

```
cd server
node tools/play-order.mjs build <Data Files> <out> --pack <openmw-web-assets.bsa>
node tools/play-order.mjs check <Data Files> <out> --pack <openmw-web-assets.bsa>
```

`build` reads every file back and compares it with the original before it gives the archive its name; `check` does it again, on
any machine that has both. The same input always gives the same names. The output holds retail files: **never in git, never in
`fsroot/gamedata`, never in an image.**

## 3. Try them in the game (before any swap)

In the worktree a harness run uses: `<out>` as `play/playorder/`, and the files of `<out>/pack/` in `play/moddata/` (both are ignored by git;
hard links, no symlinks). Every scenario then plays on the new files; take the folder away and it plays on the originals. Good
ones: s1683 (a cold new game to the dock; compare its `boot set: N chunks`), s905 (the boat to Seyda Neen), s1719 (a slow line).

## 4. The swap (a deploy: only with the maintainer's go-ahead for it)

The release with this code goes first; it changes nothing by itself: without `playorder.json` the manifest names no archive in play order, and then
the page asks for no list beside the pack, waits for nothing and deletes nothing it has stored. The box needs 0.5 GB for the archives and 0.12 GB for the pack.

1. Copy `<out>/*.bsa` into `/opt/opentes3-mp/data/playorder/` (readable by uid 1001), then run `check` there against the
   original `gamedata`. The originals in `gamedata` stay as they are.
2. Copy `<out>/pack/*.bsa` beside the `openmw-web-assets.bsa` that is served today.
3. Switch on, last: `playorder.json` into `playorder/`, and `pack/openmw-web-assets.json` beside the pack. Copy each under
   another name and rename it. No restart: the next page that opens gets the new files. The pack's list is only looked for when the manifest
   names at least one archive, so the pack cannot be swapped alone. It has 3 s to answer; after that the start goes on with the plain pack.
4. Look for `mwdata.playorder` in the gateway's log: it names the three archives. `mwdata.playorder_skipped` says why one is not used (cut
   off on the way, made from another original); players then get the original, as before.

The deploy's data backup leaves `playorder/` out, as it does `gamedata/`.

**Never overwrite `openmw-web-assets.bsa` or an archive in `gamedata` with a re-ordered one.** The pack's address has no version, and the
length stays the same: stored pieces of the old one would be read as the new one. A changed archive in `gamedata` would also give the
upload check the wrong hashes.

## 5. Who gets what

| page | reads |
|---|---|
| open during the swap | the original, to its end, at the original's address |
| opened after it | the new files; the pieces stored of the old ones are deleted at that start, archive by archive: never of one that is still served as it was, or whose list was late or broken |
| open when we go back | its new files, as long as they lie there |
| its files are gone, or the server went back to an older release | an error for that read (404), never bytes of the other version |

## 6. Going back

Take away `playorder.json` and `openmw-web-assets.json`; leave the `.bsa` files for at least a day, for pages still open. The next page
that opens reads the originals. Players download those again as they need them. The pieces of the new files stay in their browsers (up to 0.6 GB)
until a save needs the room: nothing clears an earlier version away without a list, and the release of 2026-12-25 never did. A release from before this code
knows nothing of the folder and answers 404 for the new names, so rolling back the images needs nothing more; a page open at that moment must be reloaded.
