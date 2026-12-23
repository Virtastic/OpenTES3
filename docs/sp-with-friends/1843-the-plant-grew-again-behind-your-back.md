# 1843: one plant in six could be picked again at once by walking away and coming back

- **Where:** `server/src/persist/cellstore.ts` (`pruneRedundantViews`, `pruneIdleViews`).
- **What:** every character has their own roll of a plant (finding 137), and it grows again after 30 days of the game's time. The server also throws a
  character's copy of a container away when it holds the same as the shared row, to save room. For a plant that compares the wrong things: when the shared
  row had grown empty and the character had picked theirs bare, both were "the same". The copy went as soon as nobody was near and the cell left
  memory, and at the next visit the plant was rolled again, full.
- **Counted:** in the retail files the shared row is empty for 4,030 of 23,959 placed plants (17%).
- **How to reproduce:** pick a field, walk two cells away, come back: some of the plants give again, every time.
- **Who:** everybody. **Severity:** medium: endless ingredients (pearls, ebony and diamonds too: kollops and ore veins are such containers) for nothing but walking.
- **Live:** the build of 2026-12-09 has the same lines (read).
- **Fix:** a copy made from the character's own roll is never "the same as the row". The copies of characters who have been away for 60 days go again, too: they were compared
  with the shared row, and stayed for ever when their own roll had more in it.
- **Proof:** `server/test/organic-roll.test.ts`, two cases: pick, walk away until the cell has left memory, come back (both fail on the code before).
  Not played in a browser. Server rebuild only.
- **Ticket:** OT3-2980.
