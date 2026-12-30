# 1377: Cassius Olcinius is invisible again after a login

- **Where:** `openmw/apps/openmw/mwscript/statsextensions.cpp` (`OpRemoveSpell`): the change stays in the engine's memory.
- **Who:** a player who paid Fevyn Ralen (EB_Invisible 70 or 100, Vivec) and then logged out or reloaded the page.
  **Severity:** low (looks only). **Status:** fixed, unbuilt, unproven. **Ticket:** OT3-2555.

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

## Fix (OT3-2555)

No new fact is needed: the journal tells it. He was freed at EB_Invisible 70 and 100, and 120 comes from these two alone. When he comes into view on a page whose
journal stands there, the page takes the curse off its own copy of him (`openmw/files/data/scripts/mp/stageanims.lua`, `FREED`), as it does with the lasting animation of a stage
([186](186-endgame-collapse-lost-at-relog.md)). So those who paid long ago see him as well, and everybody else goes on not seeing him. A friend who is given the stage beside him sees him from the next time
they come to the place. The five others are left as they are: nothing shows on them.

- **Proof:** Lua runner "finding 1377"; `server/test/stageanims.test.ts` (on the retail files: he is the only one a line frees of a spell by name, and the stages are right). Not played.
- **Needs:** engine image (client Lua).
