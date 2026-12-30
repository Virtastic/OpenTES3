# 1342: a file the game waits for stood behind the disk, which was still storing the one before

- **Where:** `play/streamfs.js`, the file worker: `opfsPut`, `opfsOpen`, `settle`. Page only. **Ticket:** OT3-2574.
- **What:** the worker that reads files for the game also stores what was downloaded, and hears nothing while the disk confirms a piece (a flush).
- **Measured** (22 December, 2 MB pieces, busy laptop): the two flushes of a piece 47 to 84 ms in Firefox 162, 33 to 186 ms in Chromium, the slowest single one 0.64 and 1.1 s.
  200 reads one after the other in Firefox: middle value 0.40 s with the store on, 0.07 s with it off.

## What has become of it

1. **In play: mended** by finding [1664](1664-the-games-reads-waited-for-the-disk-to-confirm-each-stored-piece.md) (OT3-2896) and [1543](1543-a-closed-game-forgot-what-it-had-stored.md), a day after the first draft for this one, in a better way
   (it waits longer, so the system has written most by itself; the page waits for it when it goes away).
2. **Behind the loading screen: left as it was.** Every piece the game had read was flushed before its next read was heard.
3. **Closing files: left as it was, in play too.** 64 files are held open; from then on each new one closes another, and that is while the game reads. In the draft's
   measurement one close took up to 5.6 s. This is why the draft was held: the middle of the reads got quicker, the slow ones no fewer (200 files, over 1 s: 3, 2, 9 before; 7, 5, 7 after).

## The change for 2 and 3: off, `?storewait=1`

- Behind the loading screen a piece that comes while the game reads is confirmed at the first 0.25 s without a read, after 15 s at the latest. A download nobody waits for is confirmed piece by piece, as before.
- No file is closed while the game reads, up to 128 open ones (256 handles; the grey window came near 800). In a quiet moment they are closed one at a time, down to 64.
- The mark "here" still goes after the flushed bytes. A save that needs room comes before both: while it is being made nothing is flushed or closed.
  It waits 2 s for the page to say how much is used, with and without the switch; before, a page that never answered held it for good.
  A browser that never answers it about a file or the older store holds flushes and closes up for 10 s, not for good.

**The price:** a browser killed behind the loading screen downloads up to 15 s of pieces again. A page that is closed or reloaded waits 0.4 s at most for what is due (1543): that is one flush for each file
with pieces due, and on a slow disk or with many files some are downloaded again.

**Who gains:** players with many loose files (sounds, a mod's textures) and first visits on a slow or busy disk. The archives are only a few files; for them only the first part matters.

**Proof:** `storewait1342.test.ts` and "1342" in `streamfs-room.test.ts`: the real worker with a disk that takes 100 ms to flush and 200 to close. Unmeasured in a browser: 200 reads of 200 files behind the
loading screen, with and without the switch, in Firefox and Chromium: fewer reads over 1 s is what it has to show. If they are no fewer, it can go.
