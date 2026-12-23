# 2074: a house entered before its files were here stood still for up to half a minute

- **Where:** `play/streamfs.js` (`nearFiles`, `nearAsk`, `rangeFetch` in the worker; `sendNear`, `nearSync` in the page). **Ticket:** OT3-3206.
- **What the player sees:** they open a door they have not been through before, and the picture stands still.
- **Who:** everybody whose files come over the line; the slower the line, the longer. **Severity:** high. In the live build, too.
- **Live (8093645c, 10 to 23 December):** 37 of the 87 stops of a second or more with a file as their cause were on the way through a door or just after it, the
  longest 8.5 s; 7 more on a trip, the longest 14.9 s ([1981](1981-the-long-stops-before-christmas.md)).

## Cause

The page fetches the archives in pieces of 2 MB. Counted over all 1,324 interiors of the three retail files with five files or more:

| an interior needs | a quarter need at most | the middle one | nine in ten at most | the dearest |
|---|---|---|---|---|
| bytes | 2.0 MB | 2.9 MB | 5.7 MB | 11.3 MB |
| pieces of 2 MB | 37 | 50 | 71 | 89 |
| places in the archives (neighbours together) | 62 | 88 | 165 | 269 |

So 100 MB were fetched for 3 MB of need. The engine names what lies behind every teleport door within 3000 units, but at 25 Mbit/s 100 MB take 32 s, and nobody
walks that long towards a door. [1215](1215-waits-for-two-megabytes.md) shortens one read that has the line to itself. Here the reads waited behind up to four
whole pieces that shared the line.

## The mend

1. **The exact bytes of a place come first.** The page knows where each model lies; the worker reads the names of the textures in the models as they arrive, also while the
   page stands still. Neighbours less than 32 KB apart are fetched together, at most 256 KB a request, up to 16 at once.
2. **The game is served from them at once.** A read of a piece that is not here asks the worker first (`nearAsk`).
3. **The pieces of 2 MB follow afterwards**, as before.
4. **The rule:** a read the game waits for never stands behind what is only fetched ahead. While the game waits, or while exact bytes are under way, no other fetch
   begins, and those under way stop within 20 ms and go on later from where they were. Exact bytes for a door further on give way to the place being entered.

It is used for the place being entered, for every door and cell the engine names ahead, and, as far as there is room, for the area behind a door out and
for trips. The place a returning player is put in counts as here when its exact bytes are.

- **What is kept.** The exact bytes lie in the worker's memory, at most 24 MB (the dearest place out of doors needs 22), and are let go once the pieces around them are on
  the device. They are not written to the browser's store. The pieces are, so nothing is fetched again the next day. Who closes the page before the
  pieces have followed fetches those exact bytes once more.
- **More traffic:** the exact bytes come twice, once alone and once within their piece: about 3 % on top.
- **A file of its own** (not in an archive) is left as it was: its pieces are its exact bytes.
- **A request that is refused or cut off** (404, 429, 503, no line) is tried once more, or not at all after a 404; then the game reads that file with its piece, as it always did. After three
  in a row the rest of the place is not asked for by its exact bytes. The engine is never told that a file is missing because of this.
- **Off:** `?exact=0`, for everybody by an empty file `exact-off` in the shared data dir (beside `webgpu-off`): no restart, it counts from
  each player's next page load, and removing it turns the mend on again. `exact` on `[fx] off` does the same for good and needs a restart. Log: `gateway.exact_switch`.

## How many requests that is

Counted with the worker's own code and the real places of the files, 25 Mbit/s, nothing here yet. Never more than 16 at once for one person.

| place | requests | MB fetched |
|---|---|---|
| the middle interior | 103 | 3.4 |
| the largest of Vivec | 243 | 7.8 |
| Vivec, nine cells | 234 | 12.9 |
| Balmora, nine cells | 324 | 15.8 |
| Seyda Neen, nine cells | 324 | 15.8 |

Nothing of ours limits them: the game file route has no limit by address or account, and neither Caddy has one. With the real route on a laptop, 60 people asking at once for a middle house (6,540
requests) had it after 2.3 s in the middle and 3.9 s at the latest without a ceiling, 3.2 and 5.6 s under 300 Mbit/s of finding 1933's ceiling; every answer was whole. The CDN has no rule of its own that counts requests (read on 23 December).

## Before and after, in the model

The real worker code on a simulated line, an empty store, the real places of the files of three retail interiors. Seconds until the game has read them all (the longest
single wait). Only the line is in it, none of the engine's own work; one run each.

| place | line | nobody named it: before | after | named 2.5 s before: before | after |
|---|---|---|---|---|---|
| the middle interior (50 pieces, 3.1 MB) | 5 Mbit/s | 168 (6.8) | 5.7 (1.1) | 166 (6.8) | 3.2 (0.8) |
| | 25 Mbit/s | 34 (3.4) | 1.3 (0.2) | 31 (3.4) | 0.1 |
| | 100 Mbit/s | 8.7 (0.8) | 0.6 (0.1) | 6.1 (0.8) | 0.1 |
| the dearest of Vivec (84 pieces, 7.0 MB) | 5 Mbit/s | 280 (6.8) | 12.8 (1.4) | 278 (6.8) | 10.3 (1.8) |
| | 25 Mbit/s | 56 (3.4) | 2.8 (0.3) | 55 (3.4) | 0.4 |
| | 100 Mbit/s | 14.5 (0.9) | 1.4 (0.1) | 11.9 (0.8) | 0.4 |
| the Ministry of Truth (65 pieces, 4.5 MB) | 5 Mbit/s | 213 (6.8) | 8.0 (1.4) | 214 (6.8) | 5.6 (1.3) |
| | 25 Mbit/s | 44 (3.4) | 1.8 (0.3) | 41 (3.3) | 0.2 |
| | 100 Mbit/s | 11.4 (0.9) | 1.0 (0.1) | 8.7 (0.9) | 0.2 |

The live stops were shorter than the "before" of the model (8.5 s at the most), since much of what a house needs was on those players' devices already.

## What is left

- On 5 Mbit/s a large house entered in a run still takes 3 to 10 s. The bytes themselves need that long.
- **Out of doors** the grid of nine cells needs 6 MB (the middle one), 14.6 MB in Balmora and Seyda Neen, 22 MB at the most, not counting the distant land. At 25 Mbit/s that is 2 to 7 s
  for somebody who arrives with nothing here.
- The engine's own work in a load (1214) is not touched.

## Proof

`server/test/door2074.test.ts` (15): the times above on a house of the same shape, the rule, the store afterwards, the memory limit, refused requests, and the whole reader with a real worker
thread and a server, every byte compared. With the reader of before, or with one of the parts of the rule taken out, they fail. The other tests of the reader pass.
**Not run in a browser and not in a running game.** Page only: no engine build needed.
