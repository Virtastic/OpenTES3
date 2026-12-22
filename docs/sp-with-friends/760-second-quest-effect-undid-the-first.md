# 760: a second quest effect on an NPC undid the first

- **Where:** `server/src/phase/capture.ts` `nextFact`, `facts.ts` (one fact per character and ref), `relocate.ts`; `objects.lua`
  `MP_WorldCellState`.
- **What:** the server kept one fact per character about an NPC or a chest. When a quest did two things to it, the later one threw the
  earlier one away, or was itself refused:
  - Given something, then moved: the gift was gone. Varus Vatinius stood in the arena without the sword he had been handed.
  - Moved, then given something: the gift was refused. Given something where the quest had moved them: never recorded.
  - Brought in by the quest, then set down elsewhere in the same place: the NPC was hidden again (Falco Galenus, the settlers of Raven
    Rock). Brought in, then dressed or given an item: refused (Falura Llervu). Brought in, then locked: refused.
  - Hidden and shown again: everything it had been given and where it stood was forgotten (Edwinna Elbert).
  - Moved while still hidden: shown at once, before the quest was ready for it.
  - Hidden after it had been moved to another cell: a player standing there still saw it.
  - A picked lock took away the quest item that lay behind it.
- **How to reproduce:** do such a quest step, log out and back in. In the same session the player's own game still shows the right thing;
  the server's record, the sim peer and a friend in the player's world do not. 12 sequences were tried; 11 were wrong.
- **Who:** every player, alone or with friends. In the retail data about 90 NPCs and chests get two or more kinds of effect.
- **Severity:** high: the NPC a quest needs next is missing, in the wrong place or without the quest item.
- **Fix:** effects stack (`server/src/phase/layers.ts`). A fact can lie over others (`under`), one of each kind: what it carries and its
  lock, brought in, moved, in a fight or walking along, hidden, dead. Each effect changes its own layer. Only death ends them all. A fact
  with nothing under it is stored exactly as before, so saved characters need no change.
  A gift goes with the NPC to the cell it was moved to, for the player's screen, for the sim peer's copy and when it is taken. In a party,
  each friend's own record gets the effect on top of what their own quests did, instead of a copy of the causer's record.
  In the client, a moved NPC is brought in before its gifts are laid on it (at a login beside it, they had nothing to land on).
- **Proof:** `server/test/questmpstack760.test.ts`: 400 seeded runs of 14 effects by 3 to 6 characters on one ref, two of them a party;
  after every effect each character's screen is compared with a model of their own game. And the 12 sequences on the real server, with
  a relog, a stranger beside them who must be told nothing, and the gift taken once in the arena. Lua runner: the order at a login.
  Server rebuild; the client part needs an engine rebake. Not run in a browser.
- **Left:** a character who lost an earlier effect before this fix does not get it back until the script does it again.
