# 2134: a start without the asset pack waited for files nobody had asked for; and all our runs were such starts

- **Where:** `play/index.html` (`OMW_START_BYTES`, `omwStartBytes`), `wasm-build/start-bytes.mjs`; `ci/jenkins/run-harness.sh`. Page and harness only.
  **Ticket:** OT3-3285. Belongs to 1930 (OT3-3036), which is not in the live build; so neither is the page's part of this.
- **What the player sees:** nothing today: the live site serves the pack. If it does not load, or is taken out of the release, a first visit stands still before its first picture.
- **Cause:** the lists of exact bytes (1930) were recorded with `openmw-web-assets.bsa` mounted. Without it the engine reads the game's own files in its place, and those are not
  on the list: 76 files of a new character's start, 14 of a returning one's. Each miss is a piece of 2 MB.
- **How it was found:** s2221 on `65b8c54f` (WebGPU, 25 Mbit/s): 60 reads and 9.8 s of standing still before the first picture of a new character. It used 90 of the 117 ranges:
  exactly those of the pack were left out. So the harness had no pack; the live site has it. The run did not save which files waited, so that these 76 were the 60 reads is
  very likely, not proven.
- **Fix, the page:** a second list per archive: the originals of what the start takes from the pack, and the textures those models name. It is taken when the pack is not mounted.
  With the pack nothing changes. Nothing new is sent: every boot already tells the server `[assets] ... mounted` or `[assets] pack unavailable`.
- **Fix, the harness:** each run says `==> asset pack: ON` or `OFF`. `HARNESS_PACK=on` is the default and stops a run that has the retail data but no pack; `off` hides the pack from the clients.
- **The second lists are calculated, not recorded:** no game has played them yet. If s2221 with `HARNESS_PACK=off` is red with waits before the first picture, look at the files
  it names: a file missing there is a fault of the second list. With `HARNESS_PACK=on` only the recorded lists are in use.

| exact bytes a start waits for in the archives | with the pack | without |
|---|---|---|
| new character | 21.1 MB in 117 ranges | 28.6 MB |
| returning character | 15.3 MB in 65 ranges | 18.8 MB |
| title menu | 14.0 MB in 49 ranges | 15.1 MB |

It is more without the pack because its models use a few common textures where the originals name many. How much of it the engine really reads in that moment, only a run can say.

- **Proof:** `server/test/startbytes1930.test.ts` (retail data: every original and every model of the ship is held), `server/test/harness-pack2134.test.ts`. Not run in a browser.
