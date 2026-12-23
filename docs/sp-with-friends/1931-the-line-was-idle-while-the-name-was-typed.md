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
- **Not measured:** Firefox. If it drops a download at the change of page, what had come of that one file is lost (at most 32 MB).
