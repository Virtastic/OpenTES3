# 1543: a game that was closed forgot the game files it had just stored, and downloaded them again

- **Where:** `play/streamfs.js`: `opfsPut`, `settleFile`, `settle` (the file worker), `release` (the page). Page only.
- **What:** since finding [1664](1664-the-games-reads-waited-for-the-disk-to-confirm-each-stored-piece.md) (never live) a piece fetched in play is
  marked as "here" only at a quiet moment. A piece without the mark is downloaded again at the next start. Three ways to lose more than meant:
  1. **Closing.** The page tells its worker that it goes away, and the worker marks what is due; but the browser ends the worker with the page before it has
     heard that. Measured with the real file, 12 pieces (24 MB) due: closing the tab, a reload and going elsewhere kept 0 of 12, in Chromium
     9 of 9 times and in Firefox 9 of 9.
  2. **A piece stored twice** (the background fill joins no other fetch) was counted twice and taken off once. The count never came back to 0, so "due
     for 2 minutes" stayed true, and from then on every piece was confirmed as soon as nothing was read for 2 s: the wait that 1664 had removed.
  3. **A game that reads at least every 2 s** (little memory, or a slow line) had no quiet moment and never confirmed anything.
- **Who:** everybody who leaves within about 10 s of a download, or later in the cases of 2 and 3. **Severity:** medium: time and traffic, never wrong bytes.
- **Fix (OT3-2940):** the worker says how many pieces are due (`ctrl[13]`), and a page that goes away waits for them, 0.4 s at most, not at all when none is due;
  a piece counts once; after 5 minutes any moment without a read will do.
- **Measured after:** all 12 kept, the page held for 0.19 to 0.30 s, on a busy machine: Chromium 14 of 15, Firefox 20 of 20 in the later runs, 1 of 9 in an
  earlier one under more load, whose times I did not take. The limit was 0.3 s in most of these; it is 0.4 now, which was not measured by itself.
- **Not covered:** a browser that is killed, or quits all at once (0 of 12 kept, as before): what was due then is downloaded again.
- **Answers to "a steady background":** by itself it cannot hold pieces back: 2 minutes after the first one due, the next 2 s without a read confirm them. A tab
  closed after three hours loses nothing when it closes in the usual way; when it is killed, what came since the last quiet moment, 5 minutes at the most
  and a moment without a read.
- **Proof:** `storedue1543.test.ts` (the real worker on a clock of its own; the page's half against a worker that answers late, never, or has nothing due).
  The game itself was not run.
