# 817: the slab over Shishi's trapdoor was shut again for the next party, and the skull that moves it was dead

- **Where:** `server/src/core/scriptfx.ts` (the kept poses); Morrowind.esm `Shishi_door`.
- **What:** a skull at Shishi lowers a slab off the trapdoor to the cellar where Faves Andas hides (House Telvanni's Shishi
  job; House Redoran's report also asks about them). With script classes on, the first party to use it got through.
  Everybody who came after the room had stood empty saw the slab over the trapdoor again, and the skull did nothing.
- **Cause:** the skull works once and remembers it. It runs on the sim peer, for everybody, and the peer went on
  remembering. The server kept the slab's new place only for as long as the room had the same holder epoch, and a room
  that empties gets a new one at its next visit. So the skull knew it was done, and nobody was told where the slab was.
- **Live:** not looked for. It needs `scriptClasses = true`, as both deploy templates have it. With them off the skull is
  each player's own (finding 187).
- **Reproduce:** `server/test/shishi817.test.ts` (failed before: the second party was told nothing).
- **Who:** every party after the first, until the sim peer restarts. **Severity:** high for the cellar; the Telvanni job can
  be done without it. The 13 bar doors of finding 187 had the same fault: they stood shut and swung the wrong way.
- **Fix:** a pose is kept for as long as the sim peer that reported it is connected, not for the room's epoch. A new sim
  peer starts with the skull and the slab both fresh, so its poses are forgotten as before.
- **Kept:** Nchuleftingth's wall hides itself at the next visit. Akulakhan's, Arkngthand's and Dagoth Ur's doors shut again by
  themselves. Those are all the shared movers of the retail game. Sound loops still last for the epoch.
- **A sim peer that dials again:** the server forgets the poses of a connection that ended, and a move that comes to rest while
  the line is down reached nobody. So the sim peer keeps where its scripts left each thing and says it again at every grant
  of a room (`scriptfx.lua` `sayAgain`, `actors.lua`). The server passes on only what is news. Whoever is in the room, came
  while the line was down, or comes later has it right.
- **Proof:** the test, on a real server with a scripted sim peer, and `scriptfx.test.ts`. That the peer's own skull and slab stay
  as they were while the room is unloaded is read from the engine's cell store, not played. The redial: the second test
  there and the Lua runner ("finding 817"). Server and peer rebuild. Scenarios s2106 and s2107, unrun. OT3-2468.
