# 1930: the first visit waited for 250 MB before the engine began; it needs 74

- **Where:** the boot list in `play/index.html`, `preload()` in `play/streamfs.js`. Page only. **Ticket:** OT3-3036.
- **What a player sees:** "Downloading the game data" for minutes on a slow line, with a bar that stood for long and then jumped.
- **Who:** everybody without the files on the device: on release night, everybody. **Severity:** high on 25 Mbit/s and less.
  The live version does the same.
- **Cause, three things:**
  1. The first load reads 487 files out of the archives, 22 MB. They lie strewn, and the page fetched the 78 pieces of 2 MB around
     them, 160 MB. For a returning character on a new device it was 86 MB for 15.
  2. It also waited for the intro film (26 MB), the guide's lines (2 MB) and the sounds of steps, wind and doors (10 MB). None is read
     before the load is over.
  3. The bar counted files. A step sound of 20 KB moved it as far as 2 MB of an archive.
- **Fix (OT3-3036):**
  - `preload()` can fetch byte ranges (`spans`). `OMW_START_BYTES` holds those of the three starts (new character, returning character,
    title menu), recorded from the game. Low and high read the same files. The bytes stay in the page's memory until the loading screen goes (since OT3-2405, finding 1214, until the piece around them is on the device);
    what is not among them is read as ever. The whole pieces are fetched later, behind the menus and the sounds, for the next start.
  - Film, voices, sounds, in that order, are asked for when the wait is over and come while the engine loads. On a line under about
    6 Mbit/s the film is still waited for, or it would stop and start. A browser that can store nothing, or saves data, waits for all three.
  - The bar goes by bytes.
  - The small icons of effects come with the new character's menus: one was read as the film ended (0.9 s without it).
- **When it does not apply:** an archive of another size than the recorded one (another edition, a new asset pack) is fetched in whole pieces as before.
  `startbytes1930.test.ts` fails when the pack in `play/moddata` changes: record again (`wasm-build/start-bytes.mjs` says how).
- **Off switch:** `?startbytes=0`, or `startbytes` on `[fx] off` for everybody, without a release.
- **Proof:** `server/test/startbytes1930.test.ts` (10 tests, all fail on the old page; with the retail files the old page waits for 233 MB, the
  new one for less than 65, the engine's own 15 not counted). Runs in Chromium, see below. Not run against a world server, nor on WebGPU.

**Mended the same day, before any release:** on a line under about 6.4 Mbit/s the page waits for the intro in a second download, and that one took
back the memory the first had reserved for the content files. With little memory all 50 pieces of them were read back twice with the page frozen
(findings 925 and 1349 again; 100 reads in the test's model, none now). Found by a second reader. The text under the bar went back to
"0 MB · 0%" too; it goes on counting MB now, and the bar stands still until the intro is here. The 180 s are one limit for both downloads, as before.
Tests: `streamfs-startkeep.test.ts`, `startbytes1930.test.ts`; not run in a browser.

## Measured

Chromium 159, empty profile, tier low, WebGL2 in software, everything through one line of 25 Mbit/s with 40 ms delay, a busy
laptop, no world server behind it. Two runs each, both given. Seconds from the opening of the page.

| | waited for | the engine starts | first picture |
|---|---|---|---|
| new character, before | 251 MB | 101 and 140 s | 120 and 154 s |
| new character, now | 74 MB | 31 and 36 s | 46 and 51 s |
| returning character on a new device, before | 153 MB | 52 and 61 s | 73 and 80 s |
| returning character on a new device, now | 67 MB | 31 and 36 s | 49 and 51 s |

The film was here 7 to 8 s before its first picture. 3 to 5 s of each run went before the first script of the page (the laptop).

During the load the engine found every archive byte ready; before, 88 to 95 reads were not (1 to 6 s).

**Cost:** the 21 MB are downloaded twice in the end, once as ranges and once inside the pieces.
