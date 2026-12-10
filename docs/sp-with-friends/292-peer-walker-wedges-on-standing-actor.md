# 292: a walker on the peer wedges on an actor standing in its road (OT3-1740)

- **Where:** sim peer, every AI walker (AiTravel, AiEscort, AiFollow, wanderers); first seen on Ebonheart's
  causeway (1,-13).
- **What:** proof 13b, s1570 try 1 (FLAKY): vilamon, on AiTravel to the causeway's west end, stood 50 s at
  11723,-100713,1332, 1275 u short, with no cliff yield/stand line. Morrowind.esm places
  `imperial templar_ebon` on that causeway at 11662,-100693,1349: 63 u away. The walker was pressed between
  the standing guard and the parapet. Try 2 (another NPC, another approach line) walked past.
- **Who:** everyone watching that NPC; escorts and travellers with friends. Worse in multiplayer: a friend's
  avatar idle on a bridge or in a doorway is an actor that stands still for as long as its player is AFK.
- **Severity:** medium (an escort quest stalls until someone shoves or the actor wiggles free).
- **Root cause:** the peer ran with the engine default `[Game] NPCs avoid collisions = false`. A walker then
  only had ObstacleCheck's side-steps, which do not know where the blocker is; a standing actor in a narrow
  road was an obstacle "forever". OT3-656 had already made `predictAndAvoidCollisions` cheap on the peer,
  but nothing turned it on.
- **Fix:** `buildPeerSettings` (server/src/core/gamedata.ts) and the harness peer (wasm-build/mp-harness.mjs)
  write `NPCs avoid collisions = true`, `NPCs give way = true`. `Actors::predictAndAvoidCollisions`
  (mwmechanics/actors.cpp) never steers an avatar (its motion is its player's input) or a puppet (its holder's
  stream); both remain actors the others steer round.
- **Test:** server/test/peeravoid.test.ts (failed first).
- **Proof:** s1570 and s1680 (written, unrun) on the next peer build; unproven. Needs a peer (tier2) rebuild and the server; the engine
  change is inert in browsers (setting off there).
