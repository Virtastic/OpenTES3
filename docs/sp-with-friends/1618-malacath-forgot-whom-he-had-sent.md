# 1618: The page closed as Malacath spoke, and he never paid the Helm

- **Where:** `server/src/core/stuckrepair.ts` (`repairStuck`, run at every login).
- **What:** Malacath's statue in Assurdirapal writes `DA_Malacath` 10 and remembers in its own `state` that it has spoken. The journal is filed at
  once, the statue's memory up to a second later. At 60, with the last Oreyn dead, it pays the Helm of Oreyn Bearclaw only if it remembers.
- **How to reproduce:** activate the statue and lose the page within a second of the journal entry. Come back, kill Farvyn Oreyn, return to the
  statue: it says nothing, for good.
- **What it cost:** the Helm, for that character.
- **Who:** whoever leaves in that second, also through a crash or a lost connection. **Severity:** low to medium (very rare; an artifact lost).
- **How it was found:** by reading the scripts of the game's shrines beside Mehrunes Dagon's, whose question lost over a closed page is
  [1850](1850-mehrunes-dagon-asked-once.md), found and mended there. Not seen live.
- **Fix:** the memory is put back at the login for whoever stands between 10 and 69. Characters who are stuck already are mended too.
- **Proof:** `server/test/malacath1618.test.ts` plays the game's own script: no Helm without the repair, one Helm and stage 70 with it, and none twice.
  Not played in a browser.
- **Needs:** the server only. **Ticket:** OT3-2926.
