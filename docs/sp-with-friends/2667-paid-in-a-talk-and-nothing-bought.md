# 2667: a page closed just after a line that writes no stage had paid for nothing

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`packByScript`, `tick`), `global.lua` (`_onItemTransferred`).
- **What the player notices:** they order armour from Bols Indalen in Mournhold (up to 24,500 gold and 30 raw ebony), and the page is closed,
  reloaded or crashes in that moment. The gold and the ebony are gone, and he knows of no order. The same with a slave of Savile Imayn's
  (1,000 gold), a guild's pardon after an expulsion (up to 10,000 gold), a bet with Ignatius (1,000 gold), the suitor's 200 gold.
- **Who is affected:** everybody, alone or with friends, whose page goes in that second. **Severity:** medium: for good, but rare. No quest is
  lost by it. Live has it.
- **Root cause:** what a line takes is declared within a quarter of a second ([090](090-quest-item-handin-reload-keeps-item.md)). What it gives for it goes out at once only
  if the line writes a journal stage (987, 1156, 1162). Without one it waited for its own beat. In the three files 235 lines take something
  and write no stage; 197 of them set a variable, pardon or start a script.
- **Fix (OT3-3638):** a script that moves something into or out of the player's pack is looked after as one that writes a stage is: locals, globals,
  factions, scripts, spells and points go out within a few frames, and so does the pack, in a talk or outside one. At most twice a second. On a line
  that is dead they are kept for the next page, as with a stage. When a script gives something, the thing is told before the script's note that it
  gave it (the shape of [1618](1618-malacath-forgot-whom-he-had-sent.md)).
- **Left as it is:** a short gap of a few frames.
- **Proof:** 11 checks in the Lua runner; the scenario is s2443, with `server/test/s2443plan.test.ts`. Written, not run. Not played.
- **Needs:** an engine rebake (client Lua), with all its commits together. **When:** the first engine build after 1 January. **Related:** 090, 736, 737, 738, 739, 1159, 1382.
