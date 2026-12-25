# 1340: in Firefox the game stood still for 70 seconds at the first file it had to wait for

**Status:** fixed on the branch (page only, no engine rebake), measured in a real Firefox with small pages, not with the game yet. OT3-2520.

- **Where:** `play/streamfs.js`: the worker that reads the game's files, and the page's wait for it (`fetchChunkSync`, `biteSync`).
- **What a player saw:** nothing live: it came with finding 1088 (OT3-2310), which is not deployed. With it, a player in Firefox whose
  first file is not on the device yet waits 70 s in front of a still picture, and then the read fails ("read timeout").
- **Who:** everybody in Firefox. **Severity:** urgent, it would have gone out with the release.

## Cause

While the game reads a file, the page's main thread stands still and waits for the worker. Firefox answers some calls of a worker
through that very thread. Measured in Firefox 162 (Linux), page held for 3 s:

| call in the worker | what happens while the page stands still |
|---|---|
| `navigator.storage.estimate()`, `persisted()` | the whole worker stops: no timer, no message, no answer |
| `Response.arrayBuffer()`, `Blob.arrayBuffer()` | this call never ends; the rest of the worker goes on |
| `fetch` with a stream reader, a Blob's or a cached answer's stream, `FileReaderSync`, timers, the file store | fine |

Finding 1088 asked `estimate()` in the worker before the first piece was stored, in the middle of a read. The two `arrayBuffer()` calls
are older and are live: a piece from the Cache API (the network copy steps in) and the player's own Data Files (nothing steps in).

## Fix

- **Nothing the page waits for needs the page.** The worker reads through streams. The page asks the browser for the room and tells
  the worker; until it answers, pieces are stored as before.
- **A second line:** the worker counts twice a second while the game waits. If the count stands still for 4 s, the page fetches the
  piece itself. A slow line keeps counting and is never cut short. `stopped` in `__streamfsStats` counts these.

## Proof

Real Firefox 162, new profile, 2 MB pieces, reads one after the other on a busy machine:

| `play/streamfs.js` | reads | first read | failed |
|---|---|---|---|
| branch before, twice | 50 and 61 | 70.0 s both times | 1 and 1 |
| branch now, twice | 148 and 177 | under 1.5 s | 0 |
| live (8093645c) | 165 | 1.6 s | 0 |

200 reads after a warm-up, 2 MB pieces: without the file store, live had two reads of 4.1 s (the old `arrayBuffer()` wait), the new version
none over 0.45 s. With the file store both have 7 to 8 reads of 1 to 3.4 s; that part is unchanged and not explained yet.

Chromium had no read over 1 s in 200 with either version, small or large pieces, store on or off.

Tests: `streamfs-room.test.ts`, `streamfs-bites.test.ts` ("1340"), both failing before.
