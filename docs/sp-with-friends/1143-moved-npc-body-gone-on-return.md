# 1143: the body of an NPC a quest had moved was gone at the next visit

- **Where:** `server/src/core/worldstate.ts` (`farBodiesOf`, `noteFarBody`, `withBodies`, `seedVariantCorpse`),
  `server/src/persist/cellstore.ts` (`farBodies`), `server/src/server.ts` (`relocatedDeath`).
- **What:** a quest puts an NPC into another cell (Bolvyn Venim into the Arena Pit, Brallion into Fara's Hole in the Wall), and they are killed
  there. What they carried is kept with that cell (OT3-678). But no game was told that a body lies there: once the killer had left or
  reloaded, the NPC was nowhere, neither there nor at home, and nobody could reach what was left on them.
- **Reproduce:** `server/test/relocatedcorpse.test.ts`, "finding 1143".
- **Who:** whoever kills such an NPC, alone or with friends. **Severity:** medium (loot lost).
- **Fix:** the cell remembers for each killer where the NPC fell. The body lies there for them for six hours, as after a private fight (1140).
  Whoever kills the same NPC later has their own body and the first killer keeps theirs. A stranger sees nothing. A quest's script that clears the
  body away (Disable or SetDelete) clears it for good.
- **Not covered:** bodies from before this fix have no place recorded and stay hidden. In the world of a friend for whom the NPC still lives,
  the killer sees the living one there and no body (as finding 567 says).
- **Proof:** four tests on a real server, all fail before the fix. Not played in a browser. Server rebuild; a login beside the body also needs
  the engine rebake of 1142. OT3-2395. Follows 1140 and 1142.
