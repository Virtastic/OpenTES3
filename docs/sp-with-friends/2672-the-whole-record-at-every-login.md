# 2672: every login and every dropped line brought the page the whole record, most of which it never reads

- **Where:** `server/src/net/connection.ts` (`finishAuth`, `SessionWelcome.playerRecord`).
- **What the player notices:** after a long game the login takes longer, and when the line comes back in the middle of play the picture stands still for a moment.
- **Who is affected:** long games, and slow machines and lines most. **Severity:** low: nothing is lost.
- **Root cause:** the welcome held the stored record as it is. Of its 28 parts that the page puts back, the pack is the biggest. The others it never looks at, and they are the ones that grow with every hour:
  the cells changed, what scripts remember, the journal and its log, topics and answers, what 3,400 people think, the dead. Together up to about a megabyte.
  The page takes the text apart in one frame, and hands all of it on from one script to the other once more. What it needs of these comes in messages of its own right behind.
- **Fix (OT3-3663):** thirteen of those parts stay on the server.
- **Proof:** `server/test/loginrecord2672.test.ts`: a login of a long game under 20,000 characters, everything else told as before and still on record; and no script of the page asks for a part that
  is left out. Written, not run. Neither the time saved nor the game itself was measured.
- **Needs:** a server rebuild. An older page works with it: it did not read them either.
