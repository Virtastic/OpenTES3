# 890: a friend killed your hunter while you were away, and your hunt could not end

- **Where:** `server/src/server.ts` (`world.onDeathCredit`), `server/src/core/worldstate.ts` (`oweCountedKill`,
  `standAgain`).
- **What:** a hunter that a script placed comes off the count of the character whose script placed it, and of
  nobody else (finding 637). It stands in the party leader's world, so the leader can meet it and kill it alone.
  If its own character was logged out then, or the two were no longer in one party, nobody was given the death.
- **Result:** that character's `huntercount` stayed above the living hunters. BM_Ceremony2 50 and BM_BearHunt2 30
  wait for zero and never came.
- **How to reproduce:** two friends on the hunt; the follower logs out with a hunter alive; the leader kills it; the
  follower comes back.
- **Who:** the party follower in a werewolf hunt. **Severity:** high for them (the werewolf line ends).
- **Fix:** whoever kills it, the death goes to its own character if they are there, in a party or not. If they are
  not there, the server keeps it as owed (saved with the cell), and once they are back in sight of the place a
  hunter stands there again for them to kill. It is not subtracted behind their back, because the count is
  written by the game's own script on their engine, on a body it can see.
- **Proof:** `server/test/hunterwithoutowner890.test.ts` (both cases seen failing first: no hunter asked for, no
  OnDeath sent). Scenario s2032 judges the first on a real engine, not run yet. Server rebuild only. Plane OT3-2418.
- **With script classes off** the rule had no effect until finding [1552](1552-trolls-shared-out-never-eight.md) (2026-12-23).
