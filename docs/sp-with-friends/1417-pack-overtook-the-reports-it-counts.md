# 1417: after a dropped link, things picked up meanwhile were in the server's record twice

- **Where:** `openmw/files/data/scripts/mp/world.lua` `worldmp.holdPack`, `outbox.lua` `M.behind`.
- **What:** what a page has to say while the link is away waits in a queue, and goes out 30 at once and then 20 a second. The pack
  is not in that queue. It was declared in between, with the items already in it whose reports were still waiting. The server took
  each of those reports for one more item. Past a waiting quest stage, it owed the stage's item once more (the "left" of
  [737](737-the-item-of-the-last-line.md)).
- **What the player notices:** nothing on the page. Its next change of the pack puts the record right. If the page is closed before
  that, the items are there twice at the next login.
- **Who:** anybody whose link drops while they do a lot: it takes more than 30 waiting messages. **Severity:** low (items too many).
- **Fix:** the pack is declared when the queue is out, 30 s later at most (a full queue takes 20 s).
- **Proof:** "finding 1417" in `wasm-build/lua-tests/run.lua`, red before. On a real server with the old order, once: a ring
  reported after the pack that held it stood twice in the record 6.5 s later, with the page gone. Not played.
- **Needs:** an engine rebake. **Ticket:** OT3-2625.
