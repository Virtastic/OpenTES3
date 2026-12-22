# 608: what people told you just before a dropped connection was missing from the Topics tab

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (diffTopics).
- **What:** an answer an NPC gives is noted in the journal's Topics tab, and its reference is sent to the server once.
  It was sent as a plain message. A link that is already dead takes such a message without an error, and it was marked
  as told, so it was never sent again: after the next login the answer was gone from the tab. The topic itself was
  kept (that message goes through the outbox).
- **How to reproduce:** pull the network cable, ask somebody about a topic, plug it in again, reload the page, open the
  Topics tab.
- **Who:** anyone whose link dies while they talk. **Severity:** low (the person can be asked again).
- **Fix (OT3-2194):** the references go through the outbox like the topics: kept until the server acknowledges them,
  over a closed tab too.
- **Proof:** Lua runner "finding 608" (failed first). **Not proved:** not played.
- **Needs:** an engine rebake (client Lua).
