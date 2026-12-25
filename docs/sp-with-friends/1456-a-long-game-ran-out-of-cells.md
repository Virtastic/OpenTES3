# 1456: after changes in 512 cells, a character's world stopped changing

- **Where:** `server/src/phase/facts.ts` (`MAX_FACT_CELLS`, `setFact`).
- **What the player notices:** late in a long game, quests go wrong wherever this character has changed nothing yet. Whoever a stage should bring in
  or take away stays as before, a door it opens stays locked, and somebody the player killed there stands again. Cells already changed go on as normal.
- **Who:** a character with changes in 512 cells: one who does most quests of the game, sooner one who kills townspeople. Friends who see that
  character's world miss the same things. **Severity:** high for that character, as it does not heal; rare, and only after a very long time.
- **Root cause:** what differs in a character's own world is kept per cell, for at most 512 cells. Past that a change in a new cell was refused, with
  no line in the log. Counted in the retail files: quests change something in 531 cells, people who die per character stand in 913, together 1,050.
- **Fix (OT3-2732):** 2,048 cells. A change refused by this limit, or by the one per cell, writes the warning `phase.facts_full`.
- **Proof:** `server/test/phasefacts.test.ts` reads the retail files and keeps one death in each of the 913 cells: 401 were refused before, none now.
  It is skipped without the retail data. Found by counting; not seen live, not played.
- **Needs:** server rebuild.
