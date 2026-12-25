# 1586: a friend who starts a new character walked through the opening in the party leader's world

- **Where:** `server/src/phase/partyphase.ts` (`wanted`), `server/src/core/quests.ts` (`creditEligible`),
  `server/src/net/connection.ts` (`ChargenComplete`).
- **What:** a party belongs to the account, so whoever starts a new character is still in it. As soon as they stood on the dock
  with the leader anywhere near Seyda Neen, the server put them into the leader's world. The opening is meant to be theirs alone.
  Three things came with that:
  1. What the leader's own opening had sent away was sent away for the friend. `CharGenClassNPC` disables the ship, its guards and
     `CharGen Dock Guard`; the server keeps that as the leader's own facts when no simulator held the cell at that moment. The dock
     guard's `CharGenRaceNPC` opens the race window, and a disabled guard runs no script: the creation would stop on the dock.
  2. The other way round, a party followed a leader who was making a new character.
  3. Quest credit and helper gold could reach somebody in creation.
- **Out of creation:** retail ends it in `CharGenDoorExitCaptain`, which sets `CharGenState` to -1 only with the package for Caius in
  the pack, and opens the door in the same call. The client reports the end first and the step into the town second, and the step
  brings the friend into the leader's world. In the other order (seen as possible after a dropped line only) they waited for the
  next pass, up to 2 s. A slot that was there already (no provisional id) never left creation until the next login; the page always
  sends a new character's id, so that is probably not reachable today.
- **Who:** a friend who makes a second character, or starts again, while in a party, with the leader near Seyda Neen.
  **Severity:** medium (rare, but the creation cannot go on).
- **Fix (OT3-2775):** nobody in creation is put into another's world, is followed, or is credited. The report of the end takes them
  out of creation whatever slot they have, and lines the party up at once.
- **Proof:** creationparty1586.test.ts 6 of 6; 0 of 6 on the code before; with the party half of the fix alone the three cases of the
  report's own handling fail. The leader's facts are written into the record by the test: that a real opening leaves them was read
  in the code (`ownToggle`, finding 651), not seen in a running game. The 95 neighbouring
  party and creation test files pass (0 failed, 15 skipped). Server rebuild.
- **Afterwards (2026-12-23): eight server tests went red, and the tests were wrong.** Their players log in a second time without ever
  having said that creation is over, so they counted as newcomers. A player past creation does not: the slot has the mark, or the
  journal has the captain's entry, or the page says `ChargenComplete` at each login. The test helpers say it too now, and
  `creationparty1586.test.ts` has the two cases without the mark.
