# 1630: every page closed during a download left a file open on the server, and one unreadable file ended the gateway

- **Where:** `server/src/net/mwdata-routes.ts` (game files), `server/src/data/fsstorage.ts` (a player's own uploaded files).
- **What:** a file went out with `createReadStream(...).pipe(res)`. When the browser goes away in the middle, `pipe` stops
  reading and never closes the file. And nobody listened for an error of that stream: a file that is there but cannot be
  opened or read is an uncaught error, and the gateway ends on one, with everybody in the world.
- **Counted on the old code:** 100 downloads broken off, 100 files still open. The process may hold 524,288, so the leak alone
  does not stop a night; it grows with every reload during a load, until the next restart.
- **Who:** everybody, but only when a file cannot be read (a disk error, wrong rights after a copy). **Severity:** high for what
  it does, rare. Not seen live. The live version has both.
- **Fix (OT3-2805, server rebuild):** `stream.pipeline` in all places. The file is closed with the page; a read error cuts that one
  connection, is logged (`mwdata.send_failed`), and the page asks for the piece again.
- **Proof:** `server/test/mwdatarush1630.test.ts`, both cases failed on the old code.
