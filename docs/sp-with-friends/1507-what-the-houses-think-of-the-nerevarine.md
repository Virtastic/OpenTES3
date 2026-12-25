# 1507: what a line changed between two factions was lost with the page or the line

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`diffReactions`, `applyReactions`, `reset`), `outbox.lua`.
- **What:** some lines of the main quest change what the Temple, Redoran and Hlaalu think of the Nerevarine; their members like you better for it. If the page was closed within
  ten seconds of the line, or the connection was dead just then, the stage was kept and this was not, for the rest of the character's life.
- **Why:** it was looked at every ten seconds, on its own, and said once into whatever line there was. Findings 1156 to 1162 made the scripts, globals, factions, items and script
  locals of a line travel with its stage; this one was left out.
- **Who:** everybody who plays the main quest. **Severity:** low to medium (dispositions; nothing stops).
- **Reproduce:** `wasm-build/lua-tests/run.lua` "finding 1507".
- **Fix:** it is looked at with every stage, goes through the outbox like the stage, outlives the page, and the server's older word does not undo it at the return.
- **On the live server (8093645c):** yes, by its source.
- **Proof:** five checks failed before and pass now. The server takes it as it always did (its outbox asks for no names). Not played. Needs an engine rebake; no server change.
