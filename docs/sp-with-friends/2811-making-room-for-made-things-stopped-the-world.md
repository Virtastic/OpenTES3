# 2811: Making room among made things stopped the world for everybody

- **Where:** `server/src/core/recordevict.ts`, called when somebody makes a potion, a spell or an enchanted item.
- **What the player notices:** nobody moves, no door opens, no blow lands, for some seconds; then everything goes on. Every ten minutes at most for each account that is at its limit.
- **Who:** everybody online, when one of them has made 1,000 things and makes another. **Severity:** medium, and only after days of a full world: the longer the world has run, the longer it takes.
  Reckoned, not measured: 2 to 3 seconds for each GB of databases, so about 10 s after a full week with 128 people.
- **How to reproduce:** read. Make 1,001 different potions with one account while the databases are large.
- **Root cause:** to know which made things nobody has any more, the server reads every row of every database. It did that in the thread that serves everybody.
- **Fix (OT3-3753; server; tests written, not run):** the reading is done in a thread of its own. The world waits only until that thread has its view of all databases, some milliseconds, at most two
  seconds. The clean-up is asked for from 900 made things on, and nobody waits for it. Who has 1,000 all the same waits alone, 8 seconds at most, and is refused after that: the page holds an
  enchanted item back until its enchantment has a number, and gives up after 15.
  - **Nothing somebody has is lost by it:** the view of all databases is from one moment, so a thing carried from a chest into a pack is on one side at least. What is asked for or made while the
    reading goes on stays. What went all the same comes back when somebody names it (finding 2767).
  - When a database cannot be read, when a character or a room cannot be saved, or when it takes longer than a minute, nothing is cleared that time. The one who made something more is refused
    then. Before, the clean-up went on while saves failed, and could take a thing somebody had just got.
  - **When the server stops** in the middle of it, the reading ends first, so that it does not hold the databases while they are closed. Tried by hand on the reading thread alone: 2 ms.
- **Not mended by it:** who holds some 500 enchanted items has two made things for each, all in use. Nothing of theirs can be cleared, and every new one is refused. That is the limit of 1,000 itself.
- **Proof:** `server/test/recordevict.test.ts`, nine tests "finding 2811". Only the reading thread was tried by hand, cut out of the file, on three small databases (70 MB): the longest stop was 30 ms. Not played.
