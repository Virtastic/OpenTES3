# 2660: somebody I struck, or whose pocket I was caught in, thought as well of me as before

- **Where:** `openmw/apps/openmw/mwmechanics/mechanicsmanagerimp.cpp` (`reportCrime`), `mwmp/puppets.cpp`
  (`noteWitnessCrime`), `avatars.lua`, `server/src/core/quests.ts`.
- **What:** in the original, somebody you assault thinks 10 less of you for good, and somebody who catches your hand in
  their pocket 25 less, whether the fine is paid or not.
  - A blow is judged on the simulator. It kept the 10 in its own memory, for its own sums. The attacker's page was never
    told: the same disposition in the dialogue window, the same prices, the same chance to persuade. After a restart of
    the simulator nobody knew.
  - A hand in the pocket is judged on the thief's page. It took the 25 off there and told nobody: gone at the next login,
    and no part of it in what a later talk recorded.
- **How to reproduce:** strike a shopkeeper, pay the guard, talk to them: the number is the one from before. Or get caught
  picking a pocket, log out and in, and look.
- **Who:** everybody, alone or with friends. A friend beside is not concerned: it is each character's own.
- **Severity:** low (a mistake in the player's favour; 10 or 25 points of disposition). Live has it.
- **Root cause:** a change of disposition reaches the character's record from a talk or from a script's order; a crime is
  neither.
- **Fix (OT3-3621):**
  - the simulator says who was struck and by how much they think less (`PeerResentment`; a private copy as its original).
    The server adds it to that character's own standing, tells their page and the simulator, which adds it from there.
    The simulator keeps the number itself only for a private copy, which nobody tells.
  - the page notes the pocket's 25 as it notes a script's `ModDisposition`.
  - the page takes no word about a standing for three seconds after a talk (finding 1703), because such a word may be older
    than the talk. A word about a blow is not: it is marked, and taken.
- **Left as it is:** what a witness thinks until the fine is paid (50 less after an assault, for guards and others who
  report; for a theft by its value) is still known on one side only: the simulator's for a blow, the page's for a theft
  until the next login. They want to arrest the player in that time, so nobody deals with them.
- **Whose blow:** only the striker's own body counts (a summon's or a companion's blow is no assault), only the person struck,
  never a player's body (a duel), and only the blow that opens the fight: the next ones, and those after a reconnect while the
  grudge stands, are none. The word is the simulator's alone and is sent once; a login says the number again, it takes nothing.
- **Proof:** `resent2660.test.ts` (5 tests) and 2 checks in the Lua runner, green. C++ syntax-checked. Not played.
- **Needs:** an engine rebake, a peer rebuild and the server, together.
