# 981: a worn vampire clan amulet asks its question at every login

| | |
|---|---|
| Area | vampires, items with a script, login |
| Severity | medium: a question box over the first second of every session, and a "Yes" by habit moves the character to the lair |
| Who | whoever wears a clan amulet (the reward of each clan's line), the Mazed Band (Tribunal's end), or the Ring of Hircine after it has been used |
| Ticket | OT3-2135 |

**Where.** `openmw/files/data/scripts/mp/quests.lua` (item locals, finding 594),
`openmw/apps/openmw/mwlua/types/actor.cpp setEquipment`.

**What.** "Would you like to return to Ashmelech?" came up at each login while the amulet was worn. In single player it
comes once each time the amulet is put on.

**How to reproduce.** As an Aundae vampire put on the amulet, answer No, reload the page: the question is there again.

**Root cause.** These scripts ask when `OnPCEquip` is 1 and then set it to 0 themselves, with the amulet still worn. A
save game keeps that 0. The login restore makes a new amulet and equips it, which sets `OnPCEquip` to 1, as it does for
a player's own hand. Finding 594 files the locals of carried items but left out `OnPCEquip`, because the engine sets it.

**Fix.** `OnPCEquip` is filed when it is 0 on a worn item, which only its script can have done. The restore puts the
item back in the pack with -1 in that local, and the equip that follows turns -1 into 0 instead of 1. The mark is there
before the equip, so no script can see a 1 in between. The scripts treat -1 as nothing, if the equip never comes. An
item that was worn and not cleared, or not worn, is restored as before.

**Proof.** Lua runner, block "finding 594": seven new checks failed before and pass after. The C++ syntax gate is
clean. Not run in a browser; s2050 plays it (unrun).

Needs an engine rebake (client Lua and C++). The server stores the value already.
