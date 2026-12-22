# 1345: a game left by Back, a link or a typed address held the stored files, and the next start could not use them

**Status:** fixed on the branch (page only, no engine rebake), not deployed. OT3-2617.

- **What a player sees:** they leave the game with Back, a link or a typed address, come back, and the start downloads files again that are
  already on their disk (Firefox), or stands still for 2 s at each of the first two files (Chromium).
- **Who:** anybody who leaves that way, if the browser keeps the page. The game's own Exit and a reload were never affected.
- **Severity:** medium. **Not seen with the whole game:** the measurements are from a small page with the real `play/streamfs.js`.

## Cause

Both browsers keep a page that is left in memory for a while, in case the player goes back. Its worker stays too, with every file of the store
open, and an open file is locked for everybody else.

## Fix

The page already says that it is leaving (`release()`, finding 1210). The worker now closes its files at that moment and opens none until the
page is brought back.

## Measured (10 pieces of 2 MB that are on the disk already)

| the next start, after leaving by a link | before | now |
|---|---|---|
| Firefox 162 | 11 requests to the server, no file store | 0 requests |
| Firefox 162, old page holds a Web Lock, as the game does | 0 requests | not measured again |
| Chromium | first two reads 2.0 s each, 1 to 11 requests | first read 0.28 s, 0 requests |
| Chromium, old page holds a Web Lock | first two reads 2.0 s each, 11 requests | not measured again |

So in Firefox the game's lock may have hidden this already; in Chromium it does not.

**A page brought back** (Back, then Forward) reads from the store again: Firefox 1 of 1. Chromium 3 of 4 at once; once the first two reads took
2 s each and a later one 6.4 s, which I cannot explain. With the old code that was quick 4 of 4 times.

Tests: `streamfs-room.test.ts` ("1345"), `leftpage1210.test.ts`.
