# 1781: a werewolf who logged in beside people became a known werewolf, with a bounty of 1,000

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (the form is put back at the end of a login's restore),
  `openmw/apps/openmw/mwmechanics/mechanicsmanagerimp.cpp` `setWerewolf`.
- **What:** in the game, whoever changes into or out of the wolf before an NPC's eyes is a known werewolf from then on (`PCKnownWerewolf`),
  and an NPC who raises alarms adds 1,000 to the bounty. A save game stores the form and puts it back without asking who is
  watching. A login here put it back with the change itself, witnesses and all.
- **Result:** changed alone in the wilds, walked past somebody, reloaded the page: the alarm message of `sWerewolfAlarmMessage`,
  1,000 on the head (guards come after the character), and the server tells the simulator, whose people then attack the character in
  human form too.
- **Reproduce:** be the wolf, stand in sight of an NPC who has not seen the change, reload.
- **Who:** every werewolf who reloads, or comes back from a lost page or a server restart, at night with an NPC in sight. Not a
  short lost line: there the page still is the wolf and nothing is put back. **Severity:** high for them (the name stays until the
  cure). Live build: has it.
- **Fix (OT3-2947):** the login says that it restores a form (a third argument of `setWerewolf`, given nowhere else). The engine then does
  everything the form needs and leaves out the witnesses.
- **A change before people still costs the same:** the scripts' `BecomeWerewolf` and `UndoWerewolf` never pass through that argument, and
  the mark lasts only for the one call.
- **Proof:** Lua runner (the login gives the argument) and `werewolfwitness.test.ts` (the order in the engine's source). Neither the
  argument nor the early return exists in the old code. Syntax gate clean in g++ and clang. Read in the code, not seen in a game.
- **Not repaired:** nobody can tell from the record whether a known werewolf was really seen.
- **Needs:** engine rebake. The simulator's image has the same code, but only a page's own player reaches it.
