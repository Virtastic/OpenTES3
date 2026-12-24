# 2465: Mehra Milo said "follow me" for ever

- **Where:** `server/src/server.ts` (`onWalkOrder`), `server/src/core/content-table.ts` (`selfKeptActor`); the silence itself is
  `openmw/files/data/scripts/mp/quests.lua` (`npcAddr`, `armCellWatches`, `flushMemberVars`). Retail script `MehraMiloScript`.
- **What the player notices:** Mehra (Vivec, the library) walks to the back of the room and stands there. Every later greeting is
  "follow me" again. The line that writes `A1_10_MehraMilo` 20 and gives the topic "Progress of Truth" never comes.
- **Who:** everybody Caius sends to her, alone or with friends, since finding 1360. **Severity:** high: main quest. It stops nobody
  for good: her topic "Nerevarine cult" writes 50 without 20.
- **How to reproduce:** `A1_10_MehraMilo` from the start, follow her, greet her again.
- **Root cause:** her script runs on the simulator and notes the end of the walk in `travelDone`, which her greeting asks for. The simulator
  tells the server only what the script of somebody with an address notes: a net id or a place in the content files. Finding 1360 let
  each player's own copy of her walk, and a copy has neither. So its note went nowhere, and she herself never walked.
- **Fix (OT3-3459):** whoever carries a script marked `self-kept` (finding 727: the simulator's own notes, asked for by their lines and set by nobody else)
  walks as the shared NPC again, and the note reaches everybody in the cell and waits there for the next visitor. In the three
  files that is Mehra and no one else. Everybody else walks as a copy, as before.
- **What that gives back of 1360, for her alone:** two strangers see the same Mehra walk, and a stranger in conversation with her
  holds the walk until they have done, for up to two minutes. After the first walk of a simulator's life the greeting is the right one at once.
- **Who else:** the other walkers of 1360 have their script on the player's page, which files its own notes (Galbedir, Satyana, Taren
  Andoren, the throne room, Urvel Dulni), or carry no script that notes anything (Hentus Yansurnummu, Jodhur). `LocalState` on
  Fargoth is set by dialogue alone. `thendasTravel` (Arnsa Thendas) runs on the simulator, which walks her itself; nobody asks for its notes.
- **Left as it is:** what a simulator's script notes in any private copy (a fight's, an escort's) is still told to nobody. No line or
  script of the three files was found that needs it.
- **Proof:** `server/test/strangerwalk1360.test.ts` "finding 2465" (the real server, a stand-in simulator; red without the fix); the Lua runner
  "finding 2465": a copy's note goes nowhere, her own is said once. Seen without the fix: `s2057` on 109ab2100 (24 December, 12:47 UTC) and
  `s1102` on 65b8c54f. Played with the fix: `s1102` on e3469d9b, 24 December, 13:27 UTC, PASS without its line "travelDone still reads 0" (`rc-e3469d9b/z0mehra-on.out` 113 to 115): the
  first player follows her and reaches 50 by her own lines; the second gets the right greeting at once.
- **Needs:** the peer image (server part). **Related:** 727, 1360.
