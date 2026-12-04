# 180: a script's PlaceItem of a levelled creature list made a local statue (Bamz-Amschend)

| | |
|---|---|
| Ticket | OT3-1663 (child of OT3-1063) |
| Where | openmw/apps/openmw/mwscript/transformationextensions.cpp (holderActorRecord, OpPlaceItem/OpPlaceItemCell/OpPlaceAt) |
| Who | every player who watches the fabricant-vs-centurion fight in Bamz-Amschend, Hearthfire Hall (TR_Bamz 50) and comes back |
| Severity | medium (the two dwemer guardians of the aftermath are frozen statues seen by one player, and gone after a relog) |
| Status | fixed, awaiting bake/sweep (engine rebake) |

## What

`fab_cent_fight_watch` (client class: reads the player) writes TR_Bamz 50 when the player comes within 200
units, and once the player has left and come back it runs `PlaceItem "in_dwe_all_tribunal"` twice (4791 6127
12288 and 6246 3234 12288). `in_dwe_all_tribunal` is a **LEVC** (levelled creature list), not a STAT.
Finding 146 routed PlaceItem/PlaceItemCell of an actor to the holder, but asked `isActor()`, which is false for
a levelled list. So the client placed the list on its own engine: the creature it rolled was a client-only
runtime actor, AI off, never simulated by the peer, invisible to friends, and gone at relog, while
`fight_state` 3 (filed as the character's own local) stops the script from ever placing it again.

## Reproduce (before the fix)

Enter Hearthfire Hall, walk to the watcher (journal TR_Bamz 50), leave, come back: two constructs stand
motionless at the two spots and never attack; a friend sees nothing there. Relog: they are gone for good.

## Root cause and fix

`holderActorRecord(ptr, itemID)`: on a client while a holder simulates the world, an actor record is itself,
and a `CreatureLevList` is rolled here (getLevelledItem, the player's level, as vanilla rolls it); an empty roll
places nothing. PlaceItem/PlaceItemCell send the rolled creature as the finding-146 "spawn" note; PlaceAt*
rolls once per body. The peer and single player are unchanged (localSpawnsEnabled).
The retail scan shows this is the only levelled-list placement by any script in the three masters.

## Proof

`server/test/placeitemactor.test.ts` 4/4 (two new: the helper and PlaceAt's use of it, and the retail scan
`fab_cent_fight_watch:in_dwe_all_tribunal` as the only row); the source tests fail on the old code. syn-hooks
ok (both passes). Needs an engine rebake; no scenario yet (s1578 free for it).
