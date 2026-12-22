# 599: the journal's Topics tab called you "player" after a login with a self-made item in the pack

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (MP_JournalSync), `global.lua` (restoreTick).
- **What:** the Topics tab keeps what people told you, with your name, race, class and guild rank written in (1399
  answers in the three retail files say the player's name). At a login the tab is rebuilt from references, and the
  engine fills the names in as each entry is added. The login restore waits for the records of self-made things in the
  pack (a brewed potion, an enchanted ring) and is applied a frame after they arrive. The journal comes in the same
  burst and was rebuilt at once, on the engine's start character: "Greetings, player", the wrong race and class, and
  the lowest rank of every guild. The text stays like that until the next login.
- **How to reproduce:** brew a potion, talk to a few people, reload the page, open the journal's Topics tab.
- **Who:** every returning character with a self-made item. Without one the restore comes first and the names are
  right. **Severity:** low (text only).
- **Fix (OT3-2193):** the list waits until the record has been on the engine for a frame. A list from a connection that
  dropped meanwhile is thrown away; the next sync brings it again.
- **Proof:** Lua runner "finding 599" (5 checks; 4 failed first: the entry read "player"). **Not proved:** not played.
- **Needs:** an engine rebake (client Lua).
