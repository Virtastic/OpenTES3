# 2085: a game that died for lack of memory said "The game engine crashed"

- **Where:** `play/index.html` (`omwMemory`, `print`, `printErr`, `pumpFrame`, `onAbort`). **Ticket:** OT3-3180.
- **What:** the panel "The game ran out of memory", with the advice to close other tabs first, was shown for an engine that aborts. An engine that was refused memory
  mostly does not abort:
  - A refused `new` is an exception. The engine writes `Error in frame: std::bad_alloc` and goes on with that frame, or that place, half done.
  - The refusal may come on one of the threads that load places. The page watches its own thread only: nothing counted it, and no note came.
  - A refused `malloc` in one of the C libraries becomes a trap some time later: "The game engine crashed. Reload to keep playing."
- **Who:** machines with 8 GB or less, or with much else open. The live build has it. **Severity:** medium: who reloads without closing anything is soon there again.
- **Fix (page only):** the engine's first line with `bad_alloc` counts as a refused growth (the note of [2084](2084-running-out-of-memory-was-not-said.md), one `[mem] oom` line). A trap
  after a refusal shows the memory panel. Abort and trap ask the same function.
- **Limit:** a trap for another reason in a page that was refused memory earlier is called a lack of memory as well (the abort had that rule already).
- **Proof:** `server/test/clientmemory.test.ts`, failed first. Not provoked with a real engine.
