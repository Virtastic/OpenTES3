# 2413: whatever a werewolf clicked on was gone, and in nobody's pack

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`onItemActivate`); the game's own refusal: `mwworld/class.cpp` (`defaultItemActivate`).
- **What:** a werewolf cannot pick things up: the game growls and says so. But the page asks the server before it asks the game, and the server
  wrote the thing down as taken. At the next visit it was missing for that character. A thing that somebody had put down was gone for everybody.
- **How to reproduce:** as a werewolf click any loose thing; leave, wait a little, come back as a human.
- **Who:** every werewolf, and whoever leaves things near one. **Severity:** high: a quest's thing lying about is lost the same way, and the wrong
  record cannot be told from a real take afterwards, so nothing is given back by itself (staff: `restoreitem`).
- **Live:** yes, in 8093645c, by reading its code: there one click is enough. In the code to be released it took ten seconds more (finding 915).
- **Not hit:** books (they are written down once they are in the pack), chests and bodies.
- **Fix (OT3-3368):** a werewolf's click goes straight to the game, which refuses it as it always did. The server is not asked.
- **Proof:** Lua runner, "finding 2413": it fails without the fix. The refusal was read in the engine's code. No game ran.
- **Needs:** engine rebuild (client Lua).
