# 804: an open chest came along on the trip

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`kit.orderedMove`), `player.lua` (`MP_OrderedMove`),
  `shared.lua` (`closeOwnedWindows`).
- **What:** the Follow and invite cards are clicked with the cursor, and the cursor is on screen because a window is
  open. A friend looting a chest pressed Follow and arrived with the chest's window still open. Everything taken from it
  then came back out of the pack, because the chest was in another cell, and each refusal was noted against the player.
  A corpse's window did the same. A book read on a table kept its Take button. Vanilla cannot do this: an open window
  stops the game.
- **Live:** no case seen. Found by reading the code.
- **Reproduce:** Lua runner, "finding 804".
- **Who:** anyone who presses Follow or accepts an invite with such a window open. **Severity:** medium.
- **Fix:** a move the server orders closes the windows that belong to a place or a person, plus an open book or
  scroll. It covers a Follow, an invite, a staff move, `/stuck` and a respawn.
- **Kept:** the player's own pack, map and magic windows stay open. A rest or a jail term runs to its end
  (finding 555).
- **Proof:** Lua runner "finding 804": 10 checks failed before and pass after, with the real `omw/ui.lua` and a model of
  the engine's window stack. Not played in a browser. Engine rebake. OT3-2101.
