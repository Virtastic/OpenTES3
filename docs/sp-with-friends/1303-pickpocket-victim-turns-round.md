# 1303: a pickpocket's victim turned round and faced the thief as the pocket opened

- **Where:** the sim peer, `openmw/files/data/scripts/mp/actors.lua` (`MP_ActorAI`, the dialogue hold).
- **What the player saw:** I sneak up behind a merchant and reach into the pocket. The pocket opens, and in the same moment the merchant
  stands facing me. The sneak sign goes out, and a friend beside me sees the merchant spin round.
- **Reproduce:** sneak behind any person who is not fighting, activate them, look at them behind the window.
- **Who:** every pickpocket, every time. **Severity:** medium (someone who faces you counts three times as much
  against your Sneak as someone who does not: `fSneakViewMult` 1.5, `fSneakNoViewMult` 0.5).
- **Cause:** every activation of a person first asks the server for the conversation. The grant parks the person on the
  sim peer and turns them to the one who asked, since the engine's own greeting turn looks at the peer's dummy
  player. A sneaking activation is no conversation: the engine opens the pocket (`Npc::activate`).
- **Fix (OT3-2444):** the victim of a thief who sneaks is parked as before (the original stops the world while the pocket is
  open) and is not turned. The peer knows from the thief's own input that they sneak.
- **Proof:** `wasm-build/lua-tests/run.lua`, the checks "finding 1303" (failed before, pass now). No scenario has run;
  s2132 is written for it. Peer image rebuild (the script ships in the engine image too).
