# 637: two friends in one werewolf hunt could never finish it

- **Where:** `server/src/server.ts` (`onDeathCredit`), `server/src/core/worldstate.ts` (the repeat rule
  of a script's actor spawn, `privateSpawnAsker`), `server/src/persist/cellstore.ts` (`owner.by`).
- **What:** in BM_Ceremony2 and BM_BearHunt2 each player's own script places the hunters and adds one to
  that character's `huntercount` / `trackercount`; the hunter's `OnDeath` takes one off, and the stage is
  written when the count reads exactly zero. Two things broke the count in a party:
  1. the `OnDeath` of every hunter the friends killed together ran for both of them, so each count also
     lost the other friend's hunters and ended below zero;
  2. a hunter asked for within five seconds of the friend's was taken for the same spawn and never
     placed, after the script had counted it.
- **Result:** both friends on the hunt: BM_Ceremony2 50 / BM_BearHunt2 30 never came for either. A friend
  *not* on the hunt who only helped carried a negative count and used-up kills into their own hunt later:
  `huntersdead` was already 12, so no hunter came, and the count could not reach zero.
- **Who:** a party in the werewolf branch, and anyone who once helped one. **Severity:** high.
- **Fix:** the death of a script's spawn that a character's quest counts (findings 632, 636) runs
  `OnDeath` for the character whose script placed it, and such spawns are never merged between friends.
  The placement remembers that character, through a restart too. What no quest counts (an assassin) is
  shared by the party as before, and the hunters who stand in the tomb from the start still count for
  both.
- **Existing characters:** a count that already went negative is put right at the first login since [2125](2125-hunters-that-were-taken-away-are-waited-for.md).
- **Proof:** `server/test/bloodmoon-hunttogether.test.ts` (wired; both halves seen failing on their own).
  Needs a peer rebuild (server). Not played. Plane OT3-2091.
- **With script classes off** none of this ran until finding [1552](1552-trolls-shared-out-never-eight.md) (2026-12-23).
