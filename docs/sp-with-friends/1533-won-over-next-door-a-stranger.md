# 1533: after a login, somebody you had won over who stood one cell further met you as a stranger, and it was then lost

- **Where:** `server/src/core/quests.ts` (`sendPersonalDispositions`, `tellHolderOfNpc`), `net/connection.ts` (the cell change).
- **What:** how an NPC feels about you (admire, bribes, a deal, what you said) is kept on your character and given back when
  you come to him. The server gave it back only on entering exactly the cell he was in when you last talked.
  - Outdoors the eight cells around you are loaded too. Log in at one end of Balmora's bridge and talk to somebody across the
    line: he greets you, and names his prices, as if you had never met.
  - What that talk changed was then kept in place of all there had been: 40 points won over days became the 1 point of today.
  - The same for an NPC who has walked over a cell line since, or was moved to another place: never given back at all.
- **Within one session** nothing was wrong: the page remembers what it was told.
- **Reproduce:** `server/test/standingnextdoor1533.test.ts`.
- **Who:** everybody, alone too, after a login, a reload or a lost connection outdoors. **Severity:** medium (standing lost for good).
- **Fix (OT3-2828):** on entering a cell the server gives back the standing with everybody in the cells in sight that were not
  in sight before (and, as before, in the cell itself). When the simulator first speaks of an NPC in another cell than the one on
  record, the characters near him are told, and it is kept under the new cell.
- **What is already lost** cannot be brought back: the record holds the new figure only.
- **On the live server (8093645c):** yes, by its source.
- **Proof:** the test runs on the real server with a real relog: both parts fail without the fix and pass with it; controls show
  that a cell out of sight and a room indoors get nothing, and that nothing is said twice. `quests`, `worldstate`,
  `scriptdisposition` and `personaldisposition564` pass. Server rebuild only; the page takes the message as it is. No game has run.
