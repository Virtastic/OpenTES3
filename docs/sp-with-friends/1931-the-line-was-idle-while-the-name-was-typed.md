# 1931: between the sign-in and Play nothing was downloaded

- **Where:** `play/launcher.html` (the characters, `/join`). Page only. **Ticket:** OT3-3037.
- **What:** a new player types a name, makes a character and presses Play. The line does nothing meanwhile. Then the game page asks for the
  engine (15 MB) and the content files (35 MB) and the player waits for them.
- **Who:** everybody on a first visit; after a release everybody, for the new engine. **Severity:** medium. The live version has it.
- **Fix (OT3-3037):** once the player is signed in, the page asks the browser to fetch ahead (`<link rel="prefetch">`), at the lowest priority, one
  after the other: `openmw.js`, `streamfs.js`, `openmw.wasm`, `openmw.data`, then the content files, smallest first. The game page finds them in the
  browser's cache by the same address.
  - The content files only for a browser that has no store of ours yet; one that has played keeps them there.
  - Not when the browser saves data. Not the content files when they are on another host (`[content] dataOrigin`) or the account may not have them.
  - Nothing waits for it, and it shows nothing.
- **Proof:** `server/test/gameahead1931.test.ts` (4 of 5 fail on the old page; the fifth pins the addresses of the two pages to each other).
  Measured in Chromium with this code on a small page of its own, a line of 25 Mbit/s and 12 s before Play: the engine started 19 s after
  Play instead of 31 to 36. `Morrowind.esm` was half here at Play; the download went on over the change of page and was not asked for twice.
- **Firefox** (162, the same line and 12.7 s before Play, run once): it keeps what is finished. The game page got the engine and the two small content
  files from its cache, without a request. It throws away what is still on its way: 13.9 MB of `Morrowind.esm` had come, and all 31.6 MB
  were asked for again. So in Firefox that one file is left to the game page (gameahead1931.test.ts).
- **What it costs our server:** nothing more for a player who enters: the same 50 MB, earlier. For one who signs in on a new browser and never presses
  Play, 50 MB. All of it leaves our own server: the CDN keeps neither `/mwdata` (`private`) nor `openmw.wasm` and `openmw.data`.
  - Per newcomer the first 2.5 minutes take about 330 MB (two runs, 318 and 339; before finding 1930 about 255), as much as a 25 Mbit/s line and the page's pauses allow.
  - 256 people on this page in the same minute would ask for 12.8 GB: 68 s of a line of 1.5 Gbit/s. That speed is the lower of two figures
    the provider names; the line was never measured. Such a line is full with 60 people downloading at 25 Mbit/s, with or without this finding.
  - What somebody who is playing notices while the line is full was never measured.
  - **Private window in Firefox** (another agent, with `fetch()`, not with this link): a file of 15 MB was downloaded again after the change of page.
    So there the 19 MB fetched ahead may come twice. It costs data, not time, and the page cannot tell such a window. Left as it is.
