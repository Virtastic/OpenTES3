# 1156: a page closed just after a quest line kept the stage and lost the script the line started

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`onQuestUpdate`, `tick`), `outbox.lua`.
- **What:** a quest line does several things at once: it writes a journal stage, starts a script, sets a story global,
  joins a faction, adds topics. The stage went to the server in the same frame and is kept over a reload. The rest went
  out when its own poll came round: globals, factions and topics once a second, the list of running scripts every
  5 seconds, and that list was not kept over a reload.
- **What the player notices:** they close or reload the page within 5 seconds of the line. The journal says the step is
  done and the giver does not offer the line again, but nothing follows. The stronghold is never built (all three
  houses, all three phases), the sleepers' dreams after Caius's orders never come, Raven Rock never grows. A save game
  holds all of it, so the original lets the player finish.
- **Who:** anyone. About 75 retail lines write a stage and start a script.
- **Severity:** high: rare, but the quest stops for good.
- **Fix:** a stage this engine wrote makes the next tick report globals, factions, topics and scripts at once. The
  script report is a one-shot of the outbox, stored like the stage. A new script's locals follow its start; other
  locals stay plain events, because some change all the time and a one-shot costs a disk write.
- **Characters already stuck this way** are repaired at their login where the record proves it: finding [1550](1550-the-stage-without-its-script.md).
- **Proof:** Lua runner, "finding 1156": 3 checks failed before, pass after. Engine rebake. No run in a browser yet.
  OT3-2181.
