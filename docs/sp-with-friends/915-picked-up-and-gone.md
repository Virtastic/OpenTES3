# 915: an item picked up just before a reload or a dropped connection was gone for good

- **Where:** `server/src/core/worldstate.ts` (`take`), new `server/src/core/opentakes.ts`, `net/connection.ts` (the session's
  end), `openmw/files/data/scripts/mp/objects.lua`.
- **What:** a click on a loose item asks the server. The server files it as taken by this character and answers; the game
  puts the item into the pack when the answer arrives. A page that went in between (reload, closed tab, dead line) left
  the item taken and in no pack.
- **Result:** this character could never pick it up again. For a quest item (a note, a ring, an artifact on its stand)
  the quest ends there. An item somebody had dropped was in the record already, but a pack declaration sent just before
  the answer took it out again: gone for everybody.
- **How to reproduce:** click an item and reload within the round trip; on a dead line, any click before the game
  notices, up to 12 s, if the ask still got through.
- **Who:** anyone who loses the page or the line just then; the slower the line the likelier. **Severity:** high for the
  one it hits, rare. Not looked for in the live log: nothing was logged about it.
- **Fix (OT3-2449):** a take stays open until the client shows the item: its report, a declaration that counts it, or any
  declaration 10 s later. What is open when the session ends did not happen: a content item is there again for this
  character, a dropped one is put back in the pack. The same page coming back with the item after all files the take
  again, so it is not there twice. A book taken from its window, an item picked up with the cursor and a shelf purchase
  are in the pack before the ask; the client says so (`native`) and they are left as they were.
- **Proof:** `pickupdrop915.test.ts` (8 tests, on the wire and on the ledger, one on a killed server's disk; the lost item and the crossing declaration
  failed before), Lua runner for the `native` mark. Not played.
- **A server killed outright** (not restarted) ran no session's end and lost the item all the same. The open take stands in
  the character's record now, written in one step with the take; the next login settles it by the recorded pack.
- **Needs:** server rebuild and engine rebake, together: with an old client a book taken from its window in the last
  quarter of a second could be there twice.
- **With it:** `slowanswers.test.ts`: buying, selling, a pickup, a chest emptied, a hand-in and a brew with every message
  300 ms and 2 s late. Nothing lost, doubled or refused.
