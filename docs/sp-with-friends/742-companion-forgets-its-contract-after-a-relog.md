# 742: a hired companion forgot its contract when its player logged in beside it somewhere else

- **Where:** `server/src/server.ts` (`changeFact`), `server/src/core/quests.ts` (`moveCharMemberVars`,
  `storeCharMemberVar`), `server/src/phase/relocate.ts` (`placeOf`).
- **What:** whether an NPC is hired, for how long and its profit are locals of its script (`companion`,
  `contract_calvus`, `minimumProfit`). The server keeps a character's own values under the cell the NPC stood in when
  they changed, and sends them back with that cell. Finding 046 moves them when an actor everybody shares walks into
  another cell. A quest NPC who follows one character is that character's copy, and its values stayed behind:
  - After a relog anywhere but the cell they were hired in, the companion knew nothing: no companion share, for hire
    again, the time paid for lost.
  - Coming back through that first cell laid the old values on the companion, wherever it stood: a contract that had
    run on was back at its start, one that had ended was running again.
- **Reproduce:** `server/test/companionlocals742.test.ts`.
- **Who:** anyone with a companion or an escort whose script keeps such values, and any NPC a quest moves to another
  cell. **Severity:** high.
- **Fix:** when an NPC's place changes in a character's world (a door, a walk that ended, coming back to one a friend
  walked on, a quest that moves it), that character's own values move with it. Other players' values stay where their
  own NPC stands. A value reported under the NPC's home cell is filed where it stands.
- **Not covered:** values already left behind in an old cell before the fix stay there until the NPC is next moved out
  of that cell.
- **Proof:** three tests on a real server, all fail before. Not run with an engine. Server rebuild. OT3-2103.
- **In a browser:** `s1981` (two strangers hire Calvus Horatius) plays this with real clients and the real sim peer. Written, not run yet.
