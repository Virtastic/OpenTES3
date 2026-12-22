# 1382: the gold of a quest line was lost when the page closed within a quarter of a second

- **Where:** `openmw/files/data/scripts/mp/player.lua` (`onQuestUpdate`), `identity.lua` (`lookAtPackNow`).
- **What:** the page tells a quest stage at once and looks at its pack four times a second. The items a line gives are safe since
  737, from the quest tables. Its gold is in no table, so a page closed or reloaded in between left the stage without the money, and
  the line is not said again. The second open line of the list in 739.
- **Who:** the one who talks. **Severity:** low to medium, rare (0.25 s). Not looked for in the live log.
- **Fix (OT3-2626):** a stage makes the page look at its pack in the next frame. The gold, and everything else the line gave, goes
  out one or two frames after the stage instead of up to 0.25 s.
- **Proof:** Lua runner, "finding 1382" (a gain 0.04 s after the last look: nothing before, told now). Not played.
- **Left:** those one or two frames.
- **Needs:** an engine rebake.
