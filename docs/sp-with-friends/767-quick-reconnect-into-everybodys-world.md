# 767: after a quick reconnect a character stood in everybody's world

- **Where:** `server/src/phase/facts.ts` (`PhaseIndex.entry`), `server/src/phase/relocate.ts` (`MovedIndex.of`).
- **What:** a player's connection drops for a moment while an NPC walks with them. Back in the game, their screen was right, but the
  simulator had them in the world everybody shares: the companion no longer followed, their quests' NPCs were not theirs to talk to or
  to fight, and an NPC that is dead for them could attack them unseen. It stayed so until their next quest effect in that cell.
- **How to reproduce:** Bo has an NPC following and drops out. While Bo is away, a stranger's quest shows or hides somebody in the same
  cell. Bo is back before the server's next look at everybody (every 2 s).
- **Who:** anyone whose connection blinks beside other players. **Severity:** high: a quest or a fight cannot go on, and nothing says why.
- **Root cause:** which world a character is in is worked out from their record and remembered. The stranger's effect made the server file
  the walking NPCs anew, which asks for Bo's world. Bo's record is not loaded while they are away, so the answer was "nothing of
  their own", and that answer was still remembered when they came back.
- **Fix:** without a loaded record nothing is remembered. A character with no quest facts at all gets the same short answer, so this costs
  nothing.
- **Proof:** `server/test/questmprelog767.test.ts`, three cases that fail without the fix: the walk above on the real server, the world asked for
  while the player's record is not loaded, and the same for what a quest moved to another cell. The bigparty lane met the same fault from
  another side (a party leader back within two seconds, and the party's fight dropped). Found by a randomized test,
  `server/test/questmpmix.test.ts`. Server rebuild only. In a browser: s2036, passed on `65b8c54f`, 24 December (a companion stays with its player).
