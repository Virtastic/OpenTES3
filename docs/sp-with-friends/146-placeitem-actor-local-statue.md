# 146: a script's PlaceItem / PlaceItemCell of an actor made a local statue on the client

| | |
|---|---|
| Ticket | OT3-1615 (child of OT3-1063) |
| Where | openmw/apps/openmw/mwscript/transformationextensions.cpp (OpPlaceItemCell, OpPlaceItem) |
| Who | every player at the Dome of Serlyn fabricant machine (Tribunal main quest) and Hircine's werewolf statues (Bloodmoon, werestatue1/2script) |
| Severity | medium (the machine's fabricants and the maze werewolves never fight; the puzzle and the fight are skipped) |
| Status | fixed, unbaked (engine rebake) |

## What

s1556 on the hotfix 9 proof (images f694ab05) failed on both tries: "B's machine made no
fabricant in 120 s". Neither A nor B sent a single ObjectSpawnRequest in three minutes; the server
log has no `world.actor_spawn_private_forwarded`, no `object.actor_spawn_refused`, nothing.

`sotha_machine1` (client class) makes its fabricant with `PlaceItemCell "fabricant_machine_1" ...`.
PlaceAt / PlaceAtPC / PlaceAtMe on a client route an actor record to the cell's holder (a "spawn"
script note, then the server's private QuestSpawn, OT3-278). PlaceItem and PlaceItemCell did not:
they built the creature on the client's own engine, an AI-off statue with a RefNum nobody else
has, which the peer never simulates and which never attacks. So the machine "made" a statue in
each world and no fabricant ever fought anyone.

Retail actor rows of these opcodes (scan of every script): sotha_machine1 (fabricant_machine_1),
werestatue1script and werestatue2script (BM_werewolf_maze1, Hircine's maze statues that come to
life). The rest place activators or items (effects, rings, traps, loot).

## How to reproduce (before the fix)

Two friends in the Dome of Serlyn: the machine's tubes play and door 1 opens, but no server ask
appears and the fabricant at the door never moves. s1556 fails at step 1.

## Fix

`placeActorThroughHolder`: on a client while a holder simulates the world
(`!localSpawnsEnabled()`), an actor record placed by PlaceItem / PlaceItemCell becomes the same
"spawn" note PlaceAt uses (cell key of the named cell, the script's position), and nothing is
placed locally. The peer and single player are unchanged.

## Proof

server/test/placeitemactor.test.ts: 2/0 on the fix, 1/1 on the old code (source pin of both
opcodes; on retail, the actor rows are exactly the three above). s1556 needs the engine rebake.
