# 1862: while the guards fought one wanted player, any stranger could kill them for free

- **Where:** `mwmechanics/mechanicsmanagerimp.cpp` (`canCommitCrimeAgainst`), `mwmechanics/actorutil.cpp` (`foughtBySideOf`, new), `mwmp/luabindings.cpp`
  (`mp.foughtAlready`).
- **What:** somebody with a bounty of 5000 or more, or who resisted an arrest, is fighting the guards. A third player who has nothing to do with it
  strikes a guard from behind and kills him: no assault, no murder, no bounty. The town has lost its guard, and nobody is wanted for it.
- **Why:** in the original a blow at somebody who is fighting a person already is no assault, and every person but the player is one of the world. Here
  another player's body counts as that person. The murder asks the same question.
- **The same rule as finding 1615,** which closed this for the private fights only. Most guards never have one: 344 of the 391 guards placed in the three
  game files come back by themselves or have a Fight of 80 or more, so the blow lands on the guard everybody shares. Finding 565 is the
  sibling: a guard who is only on his way to an arrest.
- **Fix:** on the simulator a fight excuses a player's blow when it is their own, their party's, or one with somebody of the world. One helper now answers for
  both places. Pages and single player: as in the original.
- **What stays:** friends in the party of the wanted one may help without a crime, as before. The guard strikes back at the stranger, and from then on it is
  the stranger's own fight: one assault, and a murder when the guard dies.
- **Also changed by this:** whoever comes to the help of a stranger against somebody peaceful by nature (a guard, a witness of a theft) now commits an
  assault, as finding 1615 has it for private fights. Whoever is hostile to the helper too stays no crime, and bandits report nothing: of the 902 people with a
  Fight of 70 or more, 44 would call the guards.
- **Who:** every town with a wanted player in it. **Severity:** medium. **Live:** 8093645c has it, by its source.
- **Proof:** `server/test/friendlymatrix.test.ts` (reads the engine source, failed before; compiles and runs `canCommitCrimeAgainst` itself), `playersides.test.ts` (the rule, compiled and run), the syntax
  gate with gcc and clang. Not run in a game.
- **Needs:** peer rebuild (C++). **Ticket:** OT3-3084.
