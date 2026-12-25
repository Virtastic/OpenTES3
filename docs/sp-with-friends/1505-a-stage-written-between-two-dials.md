# 1505: a quest stage written after the line had dropped was undone when it came back

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`onQuestUpdate`, `reset`).
- **What:** the connection is lost. In the moment after that a quest moves on: a script's timer runs out, or the last answer you clicked before the game
  paused writes its stage. The connection is back, and the quest stands where it stood before; the journal says the older step.
- **Why:** a redial goes through several states (reconnecting, connecting, hello, sign-in), and each one resets what the page keeps of the session. The first
  reset keeps the quests for the return (OT3-454). A stage written after it was kept apart, and the next reset threw it away. The server never heard of it, and
  its older stage was then taken for the truth.
- **Who:** everybody whose line drops, alone or with friends; seldom, for the page pauses the game when it knows of the drop. **Severity:** high for the one it hits (a
  stage is often written once).
- **Reproduce:** `wasm-build/lua-tests/run.lua` "finding 1505".
- **Fix:** a later reset adds what was written since to what the first one kept. The return says it again, as it does with the others.
- **On the live server (8093645c):** yes, by its source.
- **Proof:** two checks failed before (the engine went from 20 back to 10, nothing was said) and pass now. The last beat of s2175 plays it: passed on `65b8c54f`, 24 December, 10:44 UTC. Needs an engine rebake.
