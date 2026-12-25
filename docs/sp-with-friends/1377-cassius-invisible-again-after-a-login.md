# 1377: Cassius Olcinius is invisible again after a login

- **Where:** `openmw/apps/openmw/mwscript/statsextensions.cpp` (`OpRemoveSpell`): the change stays in the engine's memory.
- **Who:** a player who paid Fevyn Ralen (EB_Invisible 70 or 100, Vivec) and then logged out or reloaded the page.
  **Severity:** low (looks only). **Status:** open, read in the code and the game data, not played. **Ticket:** OT3-2555.

## What the player sees

Fevyn Ralen takes 400 gold and takes the curse off Cassius. In the same session Cassius stands there for all to see on
this player's screen (and still hidden for others, whose world has not come so far: right). After a login he is
invisible again for the player who paid, though he thanks them for being visible. The quest itself goes on: every line
goes by the journal.

## Cause

The result runs `"Cassius Olcinius"->RemoveSpell "chameleon_100_unique"` on the talker's engine. An NPC's spell list is
saved nowhere: a new page builds him from the game files, with the ability.

The same holds for the five people whose disease a line of talk takes away (Bulfim gra-Shugarz, Lette, Hisin Deep-Raed,
Fedris Tharen, Assantus Hansar). Their quests go by the journal as well, so nothing is lost there but the disease's look
on them, which has none.

## Recommended fix (not made)

A fact of the character "spell gone from this NPC", kept and sent by the server as the other facts of a dialogue result
are (gifts, locks, places). It is seven lines in three games, one of them visible, so it can wait until after the
Christmas release.
